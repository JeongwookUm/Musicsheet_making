import subprocess
from pathlib import Path


def transcribe(audio_path: str, output_dir: str) -> str | None:
    """Convert audio to MIDI using Basic Pitch. Returns MIDI path or None on failure."""
    result = subprocess.run(
        ["basic-pitch", output_dir, audio_path],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        return None  # Non-fatal — drums/other may not produce clean MIDI

    audio_stem = Path(audio_path).stem
    midi_path = Path(output_dir) / f"{audio_stem}_basic_pitch.mid"
    return str(midi_path) if midi_path.exists() else None
