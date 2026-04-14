import shutil
import subprocess
from pathlib import Path


def separate(input_path: str, output_dir: str) -> dict:
    """Separate audio into 6 stems using Demucs htdemucs_6s."""
    result = subprocess.run(
        ["python", "-m", "demucs", "-n", "htdemucs_6s", "--out", output_dir, input_path],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(f"Demucs error:\n{result.stderr[-2000:]}")

    # Demucs creates: {output_dir}/htdemucs_6s/{input_stem}/{name}.wav
    # input_stem may contain song title with Korean/special chars — unsafe in URLs.
    # Move each WAV to a flat path: {output_dir}/{name}.wav
    input_stem = Path(input_path).stem
    stems_dir = Path(output_dir) / "htdemucs_6s" / input_stem
    out_dir = Path(output_dir)

    stems = {}
    for name in ["vocals", "drums", "bass", "guitar", "piano", "other"]:
        src = stems_dir / f"{name}.wav"
        if src.exists():
            dst = out_dir / f"{name}.wav"
            shutil.move(str(src), str(dst))
            stems[name] = str(dst)

    if not stems:
        raise RuntimeError("Demucs produced no output files")

    # Clean up the now-empty htdemucs_6s subtree (may contain Unicode-named dirs)
    shutil.rmtree(Path(output_dir) / "htdemucs_6s", ignore_errors=True)

    return stems
