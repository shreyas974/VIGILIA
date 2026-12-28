"""How often other speech is taken for "Hey Vigilia", per hour of speech. Faster than real time, nothing is played.

``.venv-voice\\Scripts\\python.exe voice\\false_wakes.py folder-of-wavs [--wake]``

Every file is one sentence (16 kHz mono) and goes through the same looks as in server.py: a quick look every 0.13 s
from 0.6 s, a last one at 2.4 s, and the whole sentence if none of them settled it. Computer-made speech shows only
what the words do; how often a real room wakes it is something only real rooms can show.
"""

import sys
import wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel

import wake
from server import WHISPER, glance, write_down

WINDOW = 512


def main() -> None:
    files = sorted(Path(sys.argv[1]).glob("*.wav"))
    model = WhisperModel(WHISPER, device="cpu", compute_type="int8", cpu_threads=2, num_workers=6, local_files_only=True)

    def one(path: Path) -> tuple[float, str, str]:
        with wave.open(str(path)) as f:
            sound = np.frombuffer(f.readframes(f.getnframes()), np.int16).astype(np.float32) / 32768
        loud = np.flatnonzero(np.abs(sound) > 0.01)
        said = sound[max(0, loud[0] - 3200) :] if loud.size else sound
        windows = len(said) // WINDOW
        for length in range(wake.FIRST_LOOK, min(windows, wake.LAST_LOOK) + 1, wake.EVERY):
            text = glance(model, said[: length * WINDOW])
            if wake.after_phrase(text) is not None:
                return len(sound) / 16000, path.stem, text
        text = write_down(model, said[: wake.LAST_LOOK * WINDOW] if windows > wake.LAST_LOOK else said, "en").text
        return len(sound) / 16000, path.stem, text if wake.after_phrase(text) is not None else ""

    with ThreadPoolExecutor(6) as pool:
        rows = list(pool.map(one, files))
    hours, woke = sum(r[0] for r in rows) / 3600, [r for r in rows if r[2]]
    print(f"{len(rows)} sentences, {hours:.2f} hours of speech, {len(woke)} times taken for the phrase: {len(woke) / hours:.1f} per hour")
    for _, name, text in woke[:40]:
        print(f"  {name}: {text}")


if __name__ == "__main__":
    main()
