# VIGILIA · local live conversation

This is a local experimental mode, separate from walk monitoring, the trusted contact inbox, and the emergency dialer. On this computer, VIGILIA's **AI Companion** page links to it; the hosted app has no such link. On a first visit it shows the companion immediately, with the microphone off. Click **Talk with me** and choose whether to allow it. The AI speaks first and can be interrupted. An opt-in starts the conversation on later opens of this companion in the same tab only if microphone permission is already granted and browser audio playback can start. It never prompts automatically. **Try a practice walk** simulates a spoken check-in and help choices without microphone use, location, or alerts. Closing the tab, hiding the page, or ending the conversation stops capture.

## Run it

Once it is set up (below), double-click `start-voice.cmd` in the VIGILIA folder, or run
`npm start -- --voice` in `web/`. That starts VIGILIA's practice copy and this server together and
loads the language model, so the first answer does not have to wait for it. If something is missing,
it says what, and VIGILIA itself still starts.

## Run on Ubuntu

Prerequisites: Python, Chrome, FFmpeg with the `flite` filter, a locally cached Faster-Whisper multilingual `tiny` model, and Ollama running locally with `qwen2.5:3b`. No models are pulled automatically and the prototype does not fall back to any cloud provider. On the ASUS the NVIDIA driver was not available, so Whisper and VAD use the CPU. Local inference does not guarantee performance on other devices.

```bash
uv venv .venv-voice
uv pip install --python .venv-voice/bin/python -r voice/requirements.txt
PYTHONDONTWRITEBYTECODE=1 .venv-voice/bin/python voice/server.py
```

## Run on Windows

Same prerequisites (FFmpeg on the PATH must include the `flite` filter: the full build from `winget install Gyan.FFmpeg` does). On Windows the reply text reaches FFmpeg through a file in a private temporary folder that is deleted as soon as it is spoken (Windows has no `memfd`).

```powershell
uv venv .venv-voice --python 3.12
uv pip install --python .venv-voice\Scripts\python.exe -r voice\requirements.txt
$env:PYTHONDONTWRITEBYTECODE = "1"; .venv-voice\Scripts\python.exe voice\server.py
```

Open `http://127.0.0.1:5160/conversation`. Keep the normal VIGILIA Firebase emulator preview running separately if you want to use the links back to walk setup or Nearby Help, which assume the local Site preview at port 5050. No cookies, Firebase credentials, files, or chat records are pulled into the conversation service.

## How it works

The tested default carries 16 kHz PCM over a same-origin localhost WebSocket, with browser echo cancellation requested. The experimental WebRTC path remains available via \`?transport=webrtc\`; ICE completed locally, but the DTLS handshake did not, so it is not the default. The browser resampling is not trusted for model input; the local service resamples to 16 kHz mono. Streaming Silero VAD keeps only a bounded buffer, and Faster-Whisper transcribes a finalized utterance. One local Ollama request streams a short response sentence by sentence for general conversation. Urgent and VIGILIA workflow intents use deterministic spoken responses and known buttons instead. Flite synthesizes the reply in memory; the same local connection streams chunks to playback. A detected interruption cancels turn work and stops queued playback; the explicit **Stop speaking** control remains available. The interface never sends a call or implies help was dispatched.

The service validates the local host and same-origin signaling, has no external-provider fallback, and caps active peers and session length. This is an English technical preview; conversational Kannada, real-speaker echo robustness, browser/device coverage, and protection in real-world emergencies are not validated.

## Test

```bash
.venv-voice/bin/python voice/loopback-smoke.py
node voice/browser-smoke.mjs /tmp/VIGILIA_Live_Voice.png
npm test --prefix web
```

On Windows: `.venv-voice\Scripts\python.exe voice\loopback-smoke.py` and `node voice\browser-smoke.mjs` (the screenshot goes to the temporary folder; Chrome is found in its usual install folder, or set `$env:CHROME`).

Speech fixtures are synthesized; they are not recordings of a real person. The browser test uses a synthetic microphone in a separate Chrome profile, not the operating system microphone. Record measured timing and the round-trip path separately from the brief's proposed targets. The server's first-audio number starts after VAD closes the utterance; the browser number starts at the end of the synthetic utterance, so it includes the end-of-turn silence.

## ASUS measurements

- Chrome first playback: **631 ms** after the synthetic utterance ended, for the fixed intro reply.
- Loopback transport: **492 ms** from start of the interruption fixture to the interrupt event (includes 96 ms of synthetic lead-in); **840 ms** from utterance end to first completed audio chunk for one **warm** Qwen2.5 3B answer. A standalone cold model call took about 30 seconds; this is not a general sub-second latency guarantee.
- Chrome verified decoded spoken playback, a second utterance interrupting the first, a visible 112 link without any action, and transcript clearing on end. The loopback smoke also rejected a different web origin.
- The WebRTC experiment remains unverified for this device; the default localhost PCM route avoids a failed DTLS setup. No speaker-echo or real-language quality score is claimed.
