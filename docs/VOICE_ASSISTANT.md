# Voice assistant

"VIGILIA" is a voice assistant that runs on this computer only. No cloud service, no paid service, no recording.

Hold the button → Silero finds the speech → Faster-Whisper writes it down → fixed rules, or Qwen3 4B in Ollama →
the computer's voice → playback. It can be interrupted at any time.

## Rules

- Safety requests ("I need help", "stop monitoring") are found by fixed patterns first, without a model.
- Qwen may only pick a name from a closed list, or talk. It never counts as "I'm okay".
- Starting, stopping, sharing and asking for help always need a press of a button on the page.
- Answers about the journey come from the page's real state, not from Qwen.
- Sentences in which Qwen claims to have called, sent or watched something, promises help, or says that a person or
  place is safe, are replaced by a plain correction.
- The service listens on `127.0.0.1` and accepts only pages of the local copy. The website on the internet cannot
  reach it and says so. Typed requests with fixed answers still work there.

## Measured on 26 December 2026

Ryzen 7 9700X, 15 GB memory, RTX 5060 Ti 16 GB. Windows voice, Whisper `tiny`, `qwen3:4b` from Ollama.

| What | Result |
| --- | --- |
| Model loaded | Fully on the graphics card, 2.9 GB. First load 42.7 s, afterwards 0.2 to 4 s |
| Six spoken requests | 6 of 6 understood, 12 to 50 ms after the end of the speech |
| Three typed requests in free wording | 3 of 3 right, up to 0.45 s |
| 24 sentences the prompt was not tuned on | 20 right |
| Open question to first sound | 0.5 to 0.6 s |
| Stops when interrupted | 0.24 s |

The six spoken requests used a computer voice, not real people. **Real voices, accents and street noise have not been
tested.** `voice/check.py --model` repeats this.

## A fault found and fixed

This build of Qwen3 always starts by thinking. With thinking switched off it wrote its thoughts into the answer
("Okay, the user is asking..."), and they were spoken. Real thinking took 5 to 12 seconds and often never ended.
Qwen is now held to one short field of JSON, after two example answers. It then answers in about 0.3 seconds.

## Languages

- **English**: listening, answering and speaking.
- **Kannada and Hindi**: not offered as a voice. Whisper `tiny` was not tested on them and this computer has no
  voice for them. Kannada is offered for reading, on every page.

Piper and Kokoro voices and larger Whisper models were looked at but not downloaded.

## If something is missing

The assistant page names what is missing (Ollama, the model, or the voice). Another model is used only if somebody sets
`VIGILIA_VOICE_LLM`, and the page shows its name. Nothing is swapped silently.

## The companion

The assistant has a face: a drawn pet (dog, cat, rabbit, parrot or owl), chosen and named in Settings. It shows only
what the assistant is doing: listening, thinking or speaking. It decides nothing, calls nobody and never opens the
microphone, and everything it shows is also written beside it. It sits in a corner of each page and can be dragged or
made small. It is not on the journey and help pages; there is a plain "Ask VIGILIA" button instead. Code:
`web/src/ui/pets.js`, `web/src/ui/pet-moods.js`, `web/src/ui/dock.js`.

## The spoken check-in

On the local copy, in English, the journey page can say its own question aloud, for example: "You left your route and started
running. Are you okay?" The words come from the page's state, never from Qwen. The service only writes the answer down
(message `checkin`), and the page matches it with fixed patterns, help first. An unclear answer is asked once more, then the
buttons decide. A spoken call for help opens the options; sending needs a press. Discreet mode, chosen before a journey, is text and
vibration only. An older running service speaks the question but does not listen: restart VIGILIA once.
