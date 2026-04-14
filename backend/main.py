from fastapi import FastAPI, UploadFile, File, BackgroundTasks, HTTPException, Form, Request
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from pathlib import Path
import uuid
import json
import shutil
import subprocess
from typing import Optional
import aiofiles

from services import separator, transcriber, notation

app = FastAPI(title="Music Transcriber API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

JOBS_DIR = Path("jobs")
FILES_DIR = Path("files")
JOBS_DIR.mkdir(exist_ok=True)
FILES_DIR.mkdir(exist_ok=True)

app.mount("/files", StaticFiles(directory="files"), name="files")


def read_job(job_id: str) -> dict:
    path = JOBS_DIR / f"{job_id}.json"
    if not path.exists():
        raise HTTPException(404, "Job not found")
    return json.loads(path.read_text())


def write_job(job: dict):
    path = JOBS_DIR / f"{job['id']}.json"
    path.write_text(json.dumps(job, indent=2))


def process_audio(job_id: str, input_path: str):
    job = read_job(job_id)
    job_dir = FILES_DIR / job_id
    input_stem = Path(input_path).stem

    try:
        # Step 1: Source separation with Demucs htdemucs_6s
        job.update({"status": "processing", "step": "separating", "progress": 5})
        write_job(job)

        sep_dir = job_dir / "separated"
        sep_dir.mkdir(exist_ok=True)
        stems = separator.separate(input_path, str(sep_dir))

        # Step 2: Audio -> MIDI with Basic Pitch (per stem)
        job.update({"step": "transcribing", "progress": 35})
        write_job(job)

        midi_dir = job_dir / "midi"
        midi_dir.mkdir(exist_ok=True)

        midis: dict[str, str] = {}
        total = len(stems)
        for i, (name, path) in enumerate(stems.items()):
            midi_path = transcriber.transcribe(path, str(midi_dir))
            if midi_path:
                midis[name] = midi_path
            job["progress"] = 35 + int(30 * (i + 1) / total)
            write_job(job)

        # Step 3: MIDI -> MusicXML with music21
        job.update({"step": "notating", "progress": 65})
        write_job(job)

        xml_dir = job_dir / "musicxml"
        xml_dir.mkdir(exist_ok=True)

        result_stems: dict = {}
        for i, (name, stem_path) in enumerate(stems.items()):
            xml_url: Optional[str] = None
            if name in midis:
                xml_out = str(xml_dir / f"{name}.musicxml")
                try:
                    if name in ("guitar", "bass"):
                        notation.midi_to_tab_musicxml(midis[name], xml_out, name)
                    elif name == "drums":
                        notation.midi_to_drum_musicxml(midis[name], xml_out)
                    else:
                        notation.midi_to_musicxml(midis[name], xml_out)
                    xml_url = f"/files/{job_id}/musicxml/{name}.musicxml"
                except Exception as notation_err:
                    print(f"[notation] {name} failed: {notation_err}")  # Non-fatal

            midi_filename = Path(midis[name]).name if name in midis else None
            result_stems[name] = {
                "audio": f"/wav/{job_id}/{name}",
                "midi": f"/files/{job_id}/midi/{midi_filename}" if midi_filename else None,
                "musicxml": xml_url,
            }
            job["progress"] = 65 + int(30 * (i + 1) / total)
            write_job(job)

        job.update({"status": "completed", "step": "done", "progress": 100, "stems": result_stems})
        write_job(job)

    except Exception as e:
        job.update({"status": "failed", "error": str(e)})
        write_job(job)


def download_and_process(job_id: str, url: str, job_dir: Path):
    job = read_job(job_id)
    try:
        job.update({"status": "processing", "step": "downloading", "progress": 2})
        write_job(job)

        audio_dir = job_dir / "input"
        audio_dir.mkdir(exist_ok=True)

        result = subprocess.run(
            ["yt-dlp", "--no-playlist", "-x", "--audio-format", "wav",
             "-o", str(audio_dir / "%(title)s.%(ext)s"), url],
            capture_output=True,
            text=True,
        )
        if result.returncode != 0:
            raise RuntimeError(f"yt-dlp failed:\n{result.stderr[-1000:]}")

        wav_files = list(audio_dir.glob("*.wav"))
        if not wav_files:
            raise RuntimeError("No audio file downloaded")

        process_audio(job_id, str(wav_files[0]))

    except Exception as e:
        job.update({"status": "failed", "error": str(e)})
        write_job(job)


@app.post("/api/jobs")
async def create_job(
    background_tasks: BackgroundTasks,
    file: Optional[UploadFile] = File(None),
    url: Optional[str] = Form(None),
):
    if not file and not url:
        raise HTTPException(400, "Provide a file or URL")

    job_id = str(uuid.uuid4())
    job_dir = FILES_DIR / job_id
    job_dir.mkdir()

    job = {
        "id": job_id,
        "status": "pending",
        "step": None,
        "progress": 0,
        "stems": {},
        "error": None,
    }
    write_job(job)

    if file:
        suffix = Path(file.filename or "input.mp3").suffix
        input_path = job_dir / f"input{suffix}"
        with open(input_path, "wb") as f:
            shutil.copyfileobj(file.file, f)
        background_tasks.add_task(process_audio, job_id, str(input_path))
    else:
        background_tasks.add_task(download_and_process, job_id, url, job_dir)

    return {"job_id": job_id}


@app.get("/api/jobs/{job_id}")
async def get_job(job_id: str):
    return read_job(job_id)


@app.get("/wav/{job_id}/{name}")
async def stream_wav(job_id: str, name: str, request: Request):
    """Stream WAV with Range request support (required for browser <audio> elements).
    Uses async file I/O so concurrent stem requests don't block the event loop.
    """
    wav_path = FILES_DIR / job_id / "separated" / f"{name}.wav"
    if not wav_path.exists():
        raise HTTPException(404, "Audio file not found")

    file_size = wav_path.stat().st_size
    range_header = request.headers.get("range")

    if range_header:
        # Parse "bytes=start-end"
        range_val = range_header.replace("bytes=", "")
        start_str, _, end_str = range_val.partition("-")
        start = int(start_str) if start_str else 0
        end = int(end_str) if end_str else file_size - 1
        end = min(end, file_size - 1)
        chunk_size = end - start + 1

        async def iter_file():
            async with aiofiles.open(wav_path, "rb") as f:
                await f.seek(start)
                remaining = chunk_size
                while remaining > 0:
                    data = await f.read(min(65536, remaining))
                    if not data:
                        break
                    remaining -= len(data)
                    yield data

        headers = {
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Accept-Ranges": "bytes",
            "Content-Length": str(chunk_size),
        }
        return StreamingResponse(iter_file(), status_code=206,
                                 media_type="audio/wav", headers=headers)

    async def iter_full():
        async with aiofiles.open(wav_path, "rb") as f:
            while chunk := await f.read(65536):
                yield chunk

    headers = {
        "Accept-Ranges": "bytes",
        "Content-Length": str(file_size),
    }
    return StreamingResponse(iter_full(), status_code=200,
                             media_type="audio/wav", headers=headers)
