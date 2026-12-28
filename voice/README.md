# VIGILIA local voice assistant

A small service for this computer only. It listens on `127.0.0.1:5160`, accepts pages from the local copy of
VIGILIA and from nowhere else, and uses no cloud service unless you switch on live talk with Gemini (below). The hosted website cannot reach it and says so.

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
| `gemini.py`, `test_gemini.py`, `fake_gemini.py` | Live talk with Gemini, off by default, its tests, and a stand-in for Google |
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

## Live talk with Gemini (optional, costs credit)

Everyday conversation only. While it is on, your voice and words go to Google. It is never offered during a journey, a
check-in or a request for help. The service listens beside it on this computer: words of danger end the live talk and
open the help options, but the words themselves have then already gone to Google.

1. Open https://aistudio.google.com/apikey and press "Create API key". Use a project with billing switched on: on the free
   plan Google may use what you say to improve its products.
2. Copy the key. Make a file named `gemini-key.txt` in this `voice` folder, with only the key in it. Git ignores this file.
   Do not send the key to anybody or paste it in a chat.
3. Start VIGILIA again. The Assistant page then shows "Talk live with Gemini".

It ends by itself after 75 quiet seconds or ten minutes. `VIGILIA_GEMINI_VOICE` and `VIGILIA_GEMINI_MODEL` change the voice
and the model.

## Start

Then `START_VIGILIA.cmd` starts it together with the app. By itself: `.venv-voice\Scripts\python.exe voice\server.py`.

Another model: set `VIGILIA_VOICE_LLM` (for example `qwen2.5:3b`). The page always shows which model answers; nothing is
swapped silently. Measurements and limits: `docs/VOICE_ASSISTANT.md`.
