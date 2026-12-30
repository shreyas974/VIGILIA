# Voice benchmark — 30 December 2026

All on this laptop (Ubuntu 22.04, CPU int8 with 4 threads for speech recognition, RTX 3050 4 GB for Qwen). All
speech is **computer voices** (Kokoro for English, espeak-ng for Kannada), so these numbers show how the software
and models behave. **They are not accuracy for real people**, Indian accents or noisy streets. Evidence:
`results/evidence/2026-12-29/speech_models.json`, `dictate_check.json`, and the timing runs below.

## What runs today

| Part | Model | Licence | Status |
| --- | --- | --- | --- |
| Voice gate | Silero VAD, 32 ms windows, 256 ms pre-roll | MIT | working |
| English recognition | faster-whisper `small.en` | MIT | **in use** |
| Kannada recognition | — | — | **off**: nothing installed works (below) |
| Understanding and replies | qwen3:4b in Ollama, temperature 0 for plans | Apache-2.0 | in use; fixed rules decide safety |
| English speech | Kokoro | Apache-2.0 | in use |
| Kannada speech | espeak-ng 1.50 | GPL-3.0 | in use since 29 Dec (robotic; approved by you after listening) |
| Fallbacks | Flite, then text only | | kept |

## Measured

| Measure | Result | Data |
| --- | --- | --- |
| English recognition time per sentence | 0.92–1.07 s (`small.en`), 0.87–0.98 s (`small`) | 6 sentences |
| Place names without the names list | 4/7 right | 4 sentences |
| Place names **with** the names list | **7/7** right | same names that were on the list |
| "not", "don't" kept | 6/6 sentences | |
| Kannada recognition, whisper `small`, language set to Kannada | **0/3**: repeated nonsense | espeak-ng Kannada |
| Auto language on Kannada | **0/3**: wrong language, invented English | same |
| Dictate: release to text | 2.04 s | 1 sentence, held 1.5 s pause kept whole |
| Clean-up of "Um meet me at Indiranagar, sorry, Jayanagar at six" | "Meet me at Jayanagar at six." | negations and numbers checked |
| First answer text, typed question | 1.8–1.9 s | 3 runs, "What can I do while waiting for a late bus?" |
| **First sound**, same question | 8.1 s before 30 Dec → **4.6–5.9 s** after voicing long sentences in parts | 2 runs before, 3 after |
| Whole spoken answer | 8.1–8.3 s | 3 runs |
| Kannada speech, two sentences | 5.5 s of sound, ready in 0.1 s | 1 run |
| "I need help" intent on typed text (qwen3:4b + rules) | precision 113/113 = 1.00, recall 113/129 = 0.88, **F1 0.93** | 461 typed sentences labelled by the developers |

## Not measured

- **Word error rate** on real speech, Indian English, and in background noise: there is no consented recording set.
- **Kannada character error rate:** no Kannada recogniser works yet. The test set to use would be FLEURS Kannada.
- **Kannada–English code-switching:** not tried.
- **Intent F1 for spoken Talk mode:** the seven-intent Talk format (safe, help, cancel, unsure, navigation, general,
  unknown) is **not built**. The 0.93 above is for typed text and the help intent only.
- **Kannada intelligibility by human listeners:** one listener so far (you). A real measure needs several fluent
  listeners writing down what they heard.

## Candidates to make Kannada natural (not downloaded)

Licences and sizes checked on Hugging Face on 30 Dec 2026.

| Job | Model | Licence | Download | Notes |
| --- | --- | --- | --- | --- |
| Kannada recognition | `vasista22/whisper-kannada-small` (Whisper small trained on Kannada: FLEURS, MILE, ULCA, Shrutilipi, OpenSLR) | Apache-2.0 | 0.97 GB | fits faster-whisper after a local conversion |
| Kannada recognition | `ARTPARK-IISc/whisper-small-vaani-kannada` (IISc Vaani project) | Apache-2.0 | 0.97 GB (weights only) | same route |
| Kannada and 21 more | `ai4bharat/indic-conformer-600m-multilingual` | MIT | 2.6 GB | needs a Hugging Face sign-in (gated, auto-approved) |
| Kannada and Indian English speech | `ai4bharat/indic-parler-tts` (0.9 B) | Apache-2.0 | 3.75 GB | most natural candidate; gated, so **you** sign in to Hugging Face; slow on this GPU, untested here |
| Kannada speech | `facebook/mms-tts-kan` | **CC-BY-NC-4.0** (non-commercial) | 0.15 GB | small and quick; licence limits use |
| Test speech | FLEURS Kannada test split (Google) | CC-BY-4.0 | 0.62 GB | real read Kannada speech; for CER only |

Nothing replaces a working part until it is measured: Kannada recognition on the FLEURS test set (character error
rate, time per sentence), and the voice by listeners.
