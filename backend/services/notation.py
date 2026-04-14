import xml.etree.ElementTree as ET

from music21 import converter, environment

environment.set("autoDownload", "deny")

# ── Tuning ───────────────────────────────────────────────────────────────────
_GUITAR_TUNING_MIDI   = [40, 45, 50, 55, 59, 64]   # E2 A2 D3 G3 B3 E4
_BASS_TUNING_MIDI     = [28, 33, 38, 43]            # E1 A1 D2 G2

# High → low (string 1 = highest pitch) for MusicXML staff-tuning
_GUITAR_STRING_TUNING = [("E",4),("B",3),("G",3),("D",3),("A",2),("E",2)]
_BASS_STRING_TUNING   = [("G",2),("D",2),("A",1),("E",1)]

_STEP_SEMITONES = {"C":0,"D":2,"E":4,"F":5,"G":7,"A":9,"B":11}
_MAX_FRET       = 22
_CYMBAL_THRESH  = 64    # MIDI E4 — above this → X notehead for drums


# ── Helpers ──────────────────────────────────────────────────────────────────

def _ns(root):
    raw = root.tag
    ns_uri = raw[1:raw.index("}")] if raw.startswith("{") else ""
    if ns_uri:
        ET.register_namespace("", ns_uri)
    return ns_uri, (lambda name: f"{{{ns_uri}}}{name}" if ns_uri else name)


def _xml_pitch_to_midi(step: str, octave: int, alter: float = 0.0) -> int:
    return (octave + 1) * 12 + _STEP_SEMITONES[step] + round(alter)


def _best_fret(midi_pitch: int, tuning: list) -> tuple[int, int] | None:
    """Return (string_num, fret_num). string 1 = highest pitch. Prefer low fret."""
    best = None
    n = len(tuning)
    for i, open_midi in enumerate(tuning):
        fret = midi_pitch - open_midi
        if 0 <= fret <= _MAX_FRET:
            string_num = n - i
            if best is None or fret < best[1]:
                best = (string_num, fret)
    return best


def _best_fret_always(midi_pitch: int, tuning: list) -> tuple[int, int]:
    """Like _best_fret but always returns a position (never None).
    For out-of-range notes, tries octave transpositions then falls back to open lowest string.
    Every note in a TAB staff needs a position or OSMD/VexFlow crashes.
    """
    pos = _best_fret(midi_pitch, tuning)
    if pos:
        return pos
    for delta in (12, -12, 24, -24):
        pos = _best_fret(midi_pitch + delta, tuning)
        if pos:
            return pos
    return (len(tuning), 0)   # open lowest string as last resort


def _note_midi_from_xml(pitch_el, t) -> int | None:
    """Extract MIDI pitch number from a MusicXML <pitch> element, or None if malformed."""
    step_el   = pitch_el.find(t("step"))
    octave_el = pitch_el.find(t("octave"))
    alter_el  = pitch_el.find(t("alter"))
    if step_el is None or octave_el is None:
        return None
    return _xml_pitch_to_midi(
        step_el.text, int(octave_el.text),
        float(alter_el.text) if alter_el is not None else 0.0,
    )


def _strip_tuplets(root, t) -> None:
    """Remove <time-modification> and <tuplet> elements.
    OSMD 1.8.8 crashes in finalizeTuplets() when it encounters these.
    Removing them keeps note durations intact but drops tuplet bracket display.
    """
    for note_el in root.iter(t("note")):
        tm = note_el.find(t("time-modification"))
        if tm is not None:
            note_el.remove(tm)
        notations_el = note_el.find(t("notations"))
        if notations_el is not None:
            for tup in list(notations_el.findall(t("tuplet"))):
                notations_el.remove(tup)


# ── Public API ────────────────────────────────────────────────────────────────

def midi_to_musicxml(midi_path: str, output_path: str) -> str:
    """Convert MIDI to standard MusicXML using music21."""
    score = converter.parse(midi_path)
    score.write("musicxml", fp=output_path)
    return output_path


def midi_to_tab_musicxml(midi_path: str, output_path: str, stem_name: str) -> str:
    """Convert MIDI to tablature MusicXML for guitar or bass.

    Fixes applied vs vanilla music21 output:
    - Instrument name corrected (music21 defaults to "Electric Piano" from MIDI)
    - <attributes> rebuilt with correct MusicXML order: divisions→key→time→clef→staff-details
    - Key signature added (OSMD requires it even with TAB clef)
    - Every pitched note gets <technical><string><fret>; out-of-range notes are
      octave-transposed to keep them on the neck so OSMD never encounters a
      fret-less note in TAB context (which causes a VexFlow RuntimeError)
    - Tuplet markup stripped (OSMD 1.8.8 finalizeTuplets() bug)
    """
    if stem_name == "bass":
        tuning_midi, string_tuning = _BASS_TUNING_MIDI, _BASS_STRING_TUNING
        part_name, part_abbr       = "Bass", "B."
        instr_name, instr_abbr     = "Electric Bass Guitar", "E.B."
    else:
        tuning_midi, string_tuning = _GUITAR_TUNING_MIDI, _GUITAR_STRING_TUNING
        part_name, part_abbr       = "Guitar", "Gtr."
        instr_name, instr_abbr     = "Electric Guitar", "E.Gtr."

    score = converter.parse(midi_path)
    score.write("musicxml", fp=output_path)

    tree = ET.parse(output_path)
    root = tree.getroot()
    _, t = _ns(root)

    # ── Fix instrument names ─────────────────────────────────────────────────
    for el in root.iter(t("part-name")):               el.text = part_name
    for el in root.iter(t("part-abbreviation")):       el.text = part_abbr
    for el in root.iter(t("instrument-name")):         el.text = instr_name
    for el in root.iter(t("instrument-abbreviation")): el.text = instr_abbr

    # ── Rebuild <attributes> with correct MusicXML ordering ─────────────────
    first_attrs = True
    for attrs_el in root.iter(t("attributes")):
        divisions_el = attrs_el.find(t("divisions"))
        time_el      = attrs_el.find(t("time"))

        for child in list(attrs_el):
            attrs_el.remove(child)

        if divisions_el is not None:
            attrs_el.append(divisions_el)

        key_el = ET.SubElement(attrs_el, t("key"))
        ET.SubElement(key_el, t("fifths")).text = "0"

        if time_el is not None:
            attrs_el.append(time_el)

        clef_el = ET.SubElement(attrs_el, t("clef"))
        ET.SubElement(clef_el, t("sign")).text = "TAB"

        if first_attrs:
            sd = ET.SubElement(attrs_el, t("staff-details"))
            ET.SubElement(sd, t("staff-lines")).text = str(len(tuning_midi))
            for i, (step, octave) in enumerate(reversed(string_tuning)):
                st = ET.SubElement(sd, t("staff-tuning"))
                st.set("line", str(i + 1))   # line 1 = lowest string (MusicXML spec)
                ET.SubElement(st, t("tuning-step")).text = step
                ET.SubElement(st, t("tuning-octave")).text = str(octave)
            first_attrs = False

    # ── Strip tuplets (OSMD 1.8.8 crash fix) ────────────────────────────────
    _strip_tuplets(root, t)

    # ── Add <technical><string><fret> to every pitched note ──────────────────
    for note_el in root.iter(t("note")):
        pitch_el = note_el.find(t("pitch"))
        if pitch_el is None:
            continue   # rest

        midi_pitch = _note_midi_from_xml(pitch_el, t)
        if midi_pitch is None:
            continue
        # Always assign a position — missing fret crashes VexFlow in TAB context
        string_num, fret_num = _best_fret_always(midi_pitch, tuning_midi)

        notations_el = note_el.find(t("notations"))
        if notations_el is None:
            notations_el = ET.SubElement(note_el, t("notations"))

        tech_el = ET.SubElement(notations_el, t("technical"))
        ET.SubElement(tech_el, t("string")).text = str(string_num)
        ET.SubElement(tech_el, t("fret")).text   = str(fret_num)

    tree.write(output_path, xml_declaration=True, encoding="UTF-8")
    return output_path


def midi_to_drum_musicxml(midi_path: str, output_path: str) -> str:
    """Convert MIDI to drum percussion MusicXML.

    - Replaces clef with <sign>percussion</sign>
    - Adds <notehead>x</notehead> for high-pitched notes (cymbals / hi-hats)
    - Strips tuplet markup (OSMD 1.8.8 crash fix)
    """
    score = converter.parse(midi_path)
    score.write("musicxml", fp=output_path)

    tree = ET.parse(output_path)
    root = tree.getroot()
    _, t = _ns(root)

    # ── Percussion clef ──────────────────────────────────────────────────────
    for attrs_el in root.iter(t("attributes")):
        for clef_el in list(attrs_el.findall(t("clef"))):
            attrs_el.remove(clef_el)
        new_clef = ET.SubElement(attrs_el, t("clef"))
        ET.SubElement(new_clef, t("sign")).text = "percussion"

    # ── Strip tuplets (OSMD 1.8.8 crash fix) ────────────────────────────────
    _strip_tuplets(root, t)

    # ── X notehead for high-pitched notes (cymbals / hi-hats) ───────────────
    for note_el in root.iter(t("note")):
        pitch_el = note_el.find(t("pitch"))
        if pitch_el is None:
            continue

        midi_pitch = _note_midi_from_xml(pitch_el, t)
        if midi_pitch is None:
            continue
        if midi_pitch >= _CYMBAL_THRESH:
            ET.SubElement(note_el, t("notehead")).text = "x"

    tree.write(output_path, xml_declaration=True, encoding="UTF-8")
    return output_path
