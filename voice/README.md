# VIGILIA local voice assistant

A small service for this computer only. It listens on `127.0.0.1:5160`, accepts pages from the local copy of
VIGILIA and from nowhere else, and uses no cloud service. The hosted website cannot reach it and says so.

Microphone (while the button is held, or after "Hey Vigilia" when that is switched on) → Silero voice detection → Faster-Whisper → fixed request rules, or
Qwen3 4B in Ollama → the voice of the computer → playback. No sound or text is stored.

| File | What it does |
| --- | --- |
| `server.py` | The service: `GET /health` and the WebSocket `/ws/voice` |
| `intents.py` | Which request a sentence is. Rules first; the model may only pick from the list, and never "I am okay" |
| `wake.py` | Whether a sentence begins with "Hey Vigilia", and whether a sound is its own voice |
| `planning.py` | Qwen chooses steps from a closed list; danger is asked about first |
| `hearing.py` | Which Whisper listens: turbo on the graphics card, else tiny on the processor |
| `speaker.py`, `kokoro.py` | The voice: Windows' own, Kokoro when `VIGILIA_VOICE=kokoro`, or Flite in FFmpeg where both are missing |
| `check.py` | Measures the real service. `--model` includes the language model |
| `handsfree_check.py`, `false_wakes.py` | Measure "Hey Vigilia": speed, interruption, own voice, false wake-ups |
| `companion_check.mjs`, `sentences/` | Test sentences and how they are marked |
| `test_intents.py`, `test_speaker.py`, `test_wake.py` | Tests of the rules, the phrase and starting the voice |

For a spoken check-in (`checkin`) it only writes the answer down; Qwen is not asked.

The assistant never sends a message, calls anyone or judges danger. It names a request; the page answers from
its own state and shows a button that the person presses.

## Set up

```powershell
uv venv .venv-voice --python 3.12
uv pip install --python .venv-voice\Scripts\python.exe -r voice\requirements.txt
ollama pull qwen3:4b
```

Whisper `tiny` must be on the computer. For the better listening, `deepdml/faster-whisper-large-v3-turbo-ct2` (1.62 GB) and the NVIDIA
libraries that come with PyTorch for CUDA 12.8 in `.venv-tts` are used when they are there.

Then `START_VIGILIA.cmd` starts it together with the app. By itself: `.venv-voice\Scripts\python.exe voice\server.py`.

Another model: set `VIGILIA_VOICE_LLM` (for example `qwen2.5:3b`). The page always shows which model answers; nothing is
swapped silently. Measurements and limits: `docs/VOICE_ASSISTANT.md`.
