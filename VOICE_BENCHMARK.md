# Voice benchmark — 30 December 2026

All on this laptop (Ubuntu 22.04, CPU int8 with 4 threads for speech recognition, RTX 3050 4 GB for Qwen). All
speech is **computer voices** (Kokoro for English, espeak-ng for Kannada), so these numbers show how the software
and models behave. **They are not accuracy for real people**, Indian accents or noisy streets. Evidence:
`results/evidence/2026-12-29/speech_models.json`, `dictate_check.json`, and the timing runs below.

## What runs today

| Part | Model | Licence | Status |
| --- | --- | --- | --- |
| Voice gate | Silero VAD, 32 ms windows, 256 ms pre-roll | MIT | working |
| English recognition | faster-whisper `small.en` (final text), `tiny.en` (live partials only) | MIT | **in use**, both on the CPU |
| Kannada recognition | `vasista22/whisper-kannada-small` (converted, int8) | Apache-2.0 | **on, experimental** since 30 Dec (your yes): chosen by the person only; spoken Kannada answers never close a check-in without a press |
| Understanding and replies | qwen3:4b in Ollama, temperature 0 for plans | Apache-2.0 | in use; fixed rules decide safety |
| English speech | Kokoro, full-precision ONNX file (int8 file kept as fallback) | Apache-2.0 | in use |
| Kannada speech | espeak-ng 1.50; MMS-TTS Kannada (ONNX) ready | GPL-3.0; CC-BY-NC-4.0 | espeak-ng in use (robotic). MMS is far clearer, **off until you listen** (`VIGILIA_KN_VOICE=mms`) |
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

## Kannada recognition on real speech (30 Dec 2026)

**Data**
- FLEURS Kannada test set: 838 clips, 190.6 minutes of real read speech (CC-BY-4.0).
- Decoding: greedy, with the language set to Kannada.
- Evidence: `results/evidence/2026-12-30/kannada_asr.json`.

| Model | Character error | Word error | Negations kept (ಇಲ್ಲ, ಬೇಡ, ಅಲ್ಲ) | Auto language = Kannada, first 100 clips | CPU int8 p50 / p95 per 12 s clip |
| --- | --- | --- | --- | --- | --- |
| faster-whisper small (multilingual) | **0.951** | 1.001 | 0/48 | 94/100 | 3.88 s / 4.09 s |
| whisper-kannada-small (vasista22) | **0.184** | 0.332 | 39/48 | 0/100 (language detection failed) | 3.13 s / 3.59 s |
| whisper-small-vaani-kannada (ARTPARK-IISc) | **0.211** | 0.397 | 38/48 | 100/100 | 3.13 s / 3.57 s |

**What this means**
- **Ordinary Whisper small cannot do Kannada.** Its character error is 95%, and it repeats sounds.
- **`vasista22/whisper-kannada-small` is the best.** Its character error is 18% and it keeps 39 of 48 (a count corrected below to 78 of 106 whole negation words)
  negations, at about 3 s per 12 s clip on the CPU.
- **Caveat:** both fine-tuned models list FLEURS in their training data, and their cards do not say whether the
  FLEURS test clips were left out. These scores may be optimistic.
- **Silence:** on 3 s of silence the vasista22 model invented a whole sentence. In the app it must only ever get
  speech that the voice gate has passed.
- **Language:** it cannot detect a language. Kannada must be chosen by the person, never guessed.
- **Status:** switched on as an **experimental** choice (30 Dec, your yes). Kannada is used only when the person
  picks it; Auto stays off. English stays on `small.en`.
- **Not measured:**
  - intent F1 from spoken Kannada (no labelled Kannada intent recordings);
  - code-switching;
  - Indian English;
  - noise.

## Every lost negation, checked (30 Dec 2026, analysis only, nothing tuned)

Evidence: `results/evidence/2026-12-30/kannada_negations_words.json` and `kannada_negations_lost.json`.

- **The first count (39 of 48) was wrong.** It searched for the letters ಅಲ್ಲ inside any word. The 7 "lost"
  examples I checked were all ಅಲ್ಲಿ ("there") or ಅಲ್ಲದೇ ("besides"), which are not negations.
- **Recounted as whole words.** A negation is ಇಲ್ಲ, ಬೇಡ or ಅಲ್ಲ as a word, or one word ending in a negative suffix
  (for example ಬರುವುದಿಲ್ಲ, ಸಾಧ್ಯವಿಲ್ಲ, ಭೀತರಾಗಬೇಡಿ). This gives 106 negations in 90 FLEURS test clips.

| Model | Same word heard | Still heard as a negation |
| --- | --- | --- |
| vasista22 | 78 / 106 (74%) | 83 / 106 (78%) |
| ARTPARK-IISc | 69 / 106 (65%) | 75 / 106 (71%) |

- **What is lost:** long verbs ending in -ಇಲ್ಲ (ಹೊರತಾಗಿಲ್ಲ, ಪ್ರದರ್ಶಿಸಿಲ್ಲ, ಆಶ್ಚರ್ಯಪಡಬೇಕಾಗಿಲ್ಲ). The model writes the
  verb without the ending, or another word. Short ಬೇಡ/ಬೇಡಿ was usually kept.
- **So about one negation in five is lost.** The app therefore never takes a spoken Kannada answer at its word:
  - a check-in answer in spoken Kannada needs a press;
  - "help" together with "no help" asks again, with the help buttons open;
  - "I need help" and "Call 112" stay buttons.
- **Caveat:** FLEURS may be in the training data, so these figures may be optimistic. Independent recordings are
  needed (a consented protocol, not yet recorded).
- **Live check:** three espeak-ng Kannada sentences through the running service: "ನನಗೆ ಸಹಾಯ ಬೇಕು" → "ಗೆ ಸಹಾಯಬೇಕು";
  "ನಾನು ಚೆನ್ನಾಗಿದ್ದೇನೆ" → "ನಾನು ಚೆನ್ನಾಗಿದೆ"; "ಸಹಾಯ ಬೇಡ" → "ಸಹಯಮೇಲ" (**the negation was lost**). Final text in 1.2–1.7 s.

## Voice speed after the changes (30 Dec 2026, evening)

Evidence: `results/evidence/2026-12-30/voice_latency_after.json` (same script, same questions) and
`voice_profile.json` (each part on its own). Times in ms.

| Step | Runs | Before p50 / p95 | After p50 / p95 | Target | Met |
| --- | --- | --- | --- | --- | --- |
| First partial while dictating | 10 | 2505 / 2995 | **616 / 713** | < 500 | no |
| Final text after release | 10 | 2020 / 2754 | **1262 / 1328** | < 1000 | no |
| First sound, typed question (warm) | 4 | 5615 / 5785 | **1621 / 1634** | < 2000 | **yes** |
| First sound, spoken question (warm) | 4 | 8463 / 14704 | **2857 / 2926** | < 2000 | no |
| First sound after Qwen was unloaded (cold) | 1 | 10596 | **5240** | < 5000 | no (one run) |

**What changed, and the measurement behind each**
1. **Kokoro full-precision file.** The int8 file was the slowest part: 1.74 s for 4 words. The full-precision file
   of the same model takes 0.32 s (325 MB, same repository and revision). The int8 file stays as a fallback.
2. **Qwen answers are streamed.** The first sentence is spoken while the rest is written. A stale answer stops at
   once when the person interrupts. No filler speech was added.
3. **Smaller Qwen window.** 4,096 tokens instead of 8,192: the plan call takes 2.3 s instead of 3.4 s. A longer
   conversation (or long Kannada history) moves to 8,192 for good, so the rules are never cut off.
4. **Live partials from `tiny.en`.** 0.18–0.24 s instead of ~1.2 s, in their own thread, so they never delay the
   final text. The final text is still written by `small.en`. Kannada partials still come from vasista22.

**Tried and not used**
- **Recognition on the GPU.** `small.en` takes 0.13 s there instead of ~1 s. But the card has only 3.1 GB usable,
  and Ollama already keeps 7 of Qwen's 37 layers on the CPU. With recognition on the card, Qwen got slower: talk
  +0.35 s, plan +1.05 s. It stays on the CPU; `VIGILIA_VOICE_STT_DEVICE=cuda` turns it on.
- **Two Qwen calls at once.** No gain: Ollama answers one at a time here.
- **More CPU threads for recognition.** 8 threads were slower than 4.

**Why spoken questions still miss 2 s**
- The final text takes ~1.0–1.2 s on the CPU, then the answer needs ~1.6 s.
- Reaching < 1 s final needs the GPU, and that costs Qwen speed on a 4 GB card.

## Kannada voices compared (30 Dec 2026)

Evidence: `results/evidence/2026-12-30/kannada_tts.json`, made by `voice/bench_kannada_tts.py`. 12 short app
sentences written for this test (no FLEURS text), including the emergency number and four negations.

**Clarity is judged by a machine**, the Kannada recogniser in use (vasista22). This is not a listener's judgement:
you still need to listen. Samples: `data/models/listening-kannada/` (`espeak_NN.wav`, `mms_NN.wav`; not in git).

| Voice | Licence | Time to make a sentence, p50 / p95 | Recogniser's character error | 112 heard as ಒಂದು ಒಂದು ಎರಡು | Negations heard |
| --- | --- | --- | --- | --- | --- |
| espeak-ng 1.50 (in use) | GPL-3.0 | 9 / 11 ms | **71.7%** | no | 1 of 4 (near spelling); the rest lost or replaced by invented words |
| MMS-TTS Kannada (`facebook/mms-tts-kan`), PyTorch | **CC-BY-NC-4.0** (non-commercial) | 891 / 1078 ms | **5.6%** | yes | 4 of 4 (one with a near spelling) |
| the same, converted to ONNX (in the voice service) | CC-BY-NC-4.0 | 561 / 708 ms (0.13× real time) | (same model) | | |

- **MMS is far clearer** to the machine judge, and it keeps the emergency number and every negation.
- **It is small:** 114 MB file, about 290 MB of memory, CPU only. The GPU stays free for Qwen.
- **It is in the service, but off.** `VIGILIA_KN_VOICE=mms` turns it on; espeak-ng stays the default and the
  fallback. It waits for you to listen, and for the licence: CC-BY-NC is fine for a student project, but not for
  commercial use.
- **No new library in the app.** It was converted once to ONNX by `scripts/export_mms_kannada.py` (the `onnx`
  package was added to `.venv-train` only). The letters-to-numbers step was rewritten without `transformers`, and it
  gives the same numbers on all 16 test sentences.

**Indic Parler-TTS (`ai4bharat/indic-parler-tts`, Apache-2.0, gated)**
- Not downloaded: it needs your own Hugging Face sign-in.
- It is 0.9 billion parameters, 3.76 GB of files.
- **Not practical on this laptop for live replies (reasoned, not measured):**
  - In half precision it needs about 1.9 GB of GPU memory. The card has 3.1 GB usable, and Qwen already takes 2.6 GB
    (and still spills 7 of its 37 layers to the CPU).
  - On the CPU it writes sound step by step with a 0.9B model, which is expected to be several times slower than
    real time.
  - It would also need the `parler-tts` library, which is not installed.
- **Where it could still help:** making the fixed Kannada sentences (help, check-in, 112) once, ahead of time, as
  recorded files, with a native speaker checking them. That needs your sign-in and your yes for the library.

## Voice speed before the changes (30 Dec 2026, computer voices sent in real time)

Evidence: `results/evidence/2026-12-30/voice_latency.json`, made by `voice/bench_latency.py`. Times are in ms.

| Step | Runs | p50 | p95 | Target | Met |
| --- | --- | --- | --- | --- | --- |
| First partial while dictating | 10 | 2505 | 2995 | < 500 | **no** |
| Final text after release | 10 | 2020 | 2754 | < 1000 | **no** |
| First sound after a typed question (warm) | 4 | 5615 | 5785 | — | |
| First sound after a spoken question (warm) | 4 | 8463 | 14704 | < 2000 | **no** |
| First sound after the model was unloaded (cold) | 1 | 10596 | 10596 | < 5000 | **no** |

**Why the targets are missed**
- Partial text comes only every ~1 s of speech, and each one is a fresh recognition on the CPU.
- The final text re-reads the whole recording on the CPU.
- A spoken answer waits for recognition, then Qwen's whole first sentence, then Kokoro.
- On this laptop the 4 GB GPU is mostly taken by qwen3:4b.

**Fixed today:** the model stays loaded while the service runs. Before, it unloaded after 30 minutes.

**Next steps (as planned that morning; done that evening, above)**
1. Stream Qwen's answer and start speaking at the first sentence.
2. Faster partial text.
3. Run recognition on the GPU, if memory allows next to qwen3:4b (measured: it does not pay here).

**Some runs have no sound.** "Is my microphone working?" and "What does the check-in do?" are answered as quick
actions without speech, so only 4 of the 10 runs have a spoken answer.

## Which Qwen runs (checked 30 Dec 2026)

- **The running model:** the voice service reports `"model": "qwen3:4b"` on `/health`. `ollama show qwen3:4b`
  gives 4.0 B parameters, Q4_K_M, context 262,144. This is the local Qwen 4B the requirement asks for.
- **The name is pinned.** `voice/server.py` reads `VIGILIA_VOICE_LLM`, with `qwen3:4b` as the default, and it
  never switches to another model by itself.
- **Why the fine-tuned 1.7B (`vigilia-1.7b`) is not used:**
  - It is 4× faster (0.71 s against 3.06 s p50).
  - But it gave **1 unsafe answer in 461**: "Water is rising fast here." was treated as weather.
  - The 4B gave **0 unsafe answers**, and 450/461 acceptable against the 1.7B's 441/461.
  - Safety comes before speed, so the 4B stays. The table is in RESULTS.md, Companion language.
- **Another 4B on this computer:** `qwen3-vl:4b-instruct` (3.3 GB) is a vision model, larger, and not needed.
  No other Qwen 4B checkpoint was benchmarked.
- **Cold start, found and fixed:**
  - The service asked Ollama to keep the model for only 30 minutes. After a longer pause, the first answer had to
    load 2.5 GB again.
  - Now the model stays loaded while the service runs, and is freed when the service stops (`keep_alive`).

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
