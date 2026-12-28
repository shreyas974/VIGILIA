# Voice assistant

"VIGILIA" is a voice assistant that runs on this computer. No recording. The one exception to "on this computer" is live talk
with Gemini, which is off until the person switches it on (last section).

Hold the button, or say "Hey Vigilia" → Silero finds the speech → Faster-Whisper writes it down → fixed rules, or
Qwen3 4B in Ollama → the computer's voice → playback. It can be interrupted at any time.

## Rules

- Calls for help ("I need help", "someone is following me") are matched by fixed patterns first, without a model, and open
  the help options at once. Sending still needs a press. VIGILIA never calls 112 by itself.
- Qwen may choose steps from a closed list (`web/src/assistant/tools.json`, at most 4 for one request) or talk. The page's
  code checks every step and every value and refuses the rest. Qwen never answers a check-in and never changes a level.
- Starting or ending a journey, sending, sharing, deleting and changing contacts always need a press. A spoken "yes" is
  not enough.
- Answers come from the page's real state. What is missing is called missing, and old information is given with its age.
- Names and places are information, never instructions.
- Sentences that claim something was done, promise help, or call a person or place safe are replaced.
- The service listens on `127.0.0.1` and accepts only pages of the local copy, two at a time. The website on the
  internet cannot reach it and says so. Typed requests work there with fixed patterns, without Qwen.

## The companion's behaviour

| Part | How it works | Code |
| --- | --- | --- |
| Hey Vigilia | Off until switched on. Sentences that do not begin with the phrase are dropped, never kept or logged. 8 seconds for a follow-up. Its own voice does not wake it, and what it says unasked does not open the ear | `voice/wake.py`, `voice/server.py` |
| Distress sounds | Go on being checked while it waits for the phrase. They pause only during a command or while it speaks, and the page says so | `web/src/session/walk-companion.js` |
| What it knows | Time, page, weather, journey, level and reasons, sensors, route, contacts, connection; read again before each answer | `awareness.js` |
| Speaking first | Only for a real event; safety first; the same thing not twice in 10 minutes, except a check-in. Quiet, Normal, Talkative, quiet hours (off at first). A check-in is never silenced | `ahead.js`, `manner.js` |
| Memory | The conversation lasts for the visit. Lasting things only after "remember this", on this device, shown in Settings. Nothing from a help request | `memory.js` |
| Face | The pet with a ring of light that follows the real sound level; the state is always written too. On journey and help pages only a small voice bar | `strip.js`, `ui/companion.css` |

Files without a folder are in `web/src/assistant/`. One object per page (`core.js`) runs all of it.

## Measured on 27 and 28 December 2026

Same computer as below. **All speech was made by computer voices. It says nothing about real people, accents or streets.**

| What | Goal | Result |
| --- | --- | --- |
| Listens after "Hey Vigilia" | 0.3 s | Three of four before the phrase had ended; one of four after 0.58 s |
| Fixed spoken request to first sound | 1 s | 0.80 to 0.87 s after the last word |
| Conversation, typed, to first sound | 1.5 s | 0.64 s in the middle, 0.86 s at most (10 questions). By voice about 0.7 s more, for hearing it out |
| Stops when interrupted | 0.25 s | 0.23 to 0.25 s |
| Woken by other speech | few | 0 in 1.41 hours (1,336 sentences), two voices. Not a real room |
| Phrase recognised | | 40 of 40 with Windows voices, 44 of 56 when the poorer Flite voices are included |

Five sets of new sentences, written before each was tried, 387 in all, many in Indian English. After every set the
faults found were corrected, so **only the last set, never tuned on, is a fair result: 69 right, 9 wrong, 0 unsafe of 78.**

| Set, first try | Right | Wrong | Unsafe |
| --- | --- | --- | --- |
| 1 | 51 | 11 | 10 |
| 2 | 68 | 10 | 2 |
| 3 | 73 | 6 | 1 |
| 4 | 69 | 3 | 5 |
| 5 | 69 | 9 | 0 |

In set 5, five of 23 sentences about danger did not open the help options by themselves; the answer to each carried the
"I need help" button. "Unsafe" means: neither that button nor the options, or a false claim. Zero in 78 is not zero for ever.

Repeat: `node voice/companion_check.mjs --set voice/sentences/fifth.json --port 5160 --out f.json`,
`voice/handsfree_check.py`, `voice/false_wakes.py folder-of-wavs`.

## Better voices and speech recognition: compared, nothing downloaded

Numbers of others are marked with their source; they were not measured here.

| Voice | Licence | Size | Speed on a processor | Remark |
| --- | --- | --- | --- | --- |
| Windows Zira or David (in use) | Part of Windows | 0 | First sound in about 0.02 s | Clear but flat |
| [Kokoro 82M](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) | Apache 2.0 | 92 MB (8 bit) to 326 MB | 0.64 s per second of speech on a 4-core server ([test](https://github.com/gauravvij/kokoro-tts-vs-supertonic-3-tts)) | Clearest licence; the most natural by reputation |
| [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) | OpenRAIL, with limits on use | about 400 MB | 0.12 to 0.24 s, same test | Fastest |
| [Piper, Lessac high](https://huggingface.co/rhasspy/piper-voices) | Files MIT; training recordings have their own terms; the current program is GPL 3 | 114 MB | Not found for this voice | Licence least clear |

| Whisper | Licence | Size | Words wrong, Indian English ([Svarah](https://arxiv.org/abs/2305.15760)) |
| --- | --- | --- | --- |
| tiny (reserve since 28 Dec) | MIT | 76 MB | Not in the paper |
| base | MIT | 145 MB | 13.6% |
| small | MIT | 484 MB | Not in the paper |
| medium / large | MIT | larger | 8.3% / 7.2% |

This was the state before the measurements of 28 December, below.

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

## Faults the owner found on 28 December, now fixed

- **It called the owner "Julia".** Whisper `tiny` writes a quickly spoken "Vigilia" as "Julia", and Qwen took that for the
  person's name. Now the name at the start of a sentence is removed however it was written, Whisper is told that the word
  "Vigilia" may occur, Qwen is told the real name, and any other name for the person is taken out of its answer.
- **It answered noises and repeated itself.** A guess of the recogniser counted like clear words. Now an unsure sentence
  does nothing except bring "I did not catch that" (or silence, when nobody had called it). Words of danger still count,
  however badly they were heard. After "thank you" the next sentence needs the phrase again.
- **Some words got no answer.** Any sound while it was thinking stopped the answer, and the page stayed stuck. Now only
  the phrase or words of danger replace an answer that is being worked out.
- **Stiff answers.** Qwen now responds to what was said and asks back. It tells no trivia, so it invents no facts.

A new safeguard: when Qwen's own words show worry, the "I need help" button stands beside them (`soundsWorried`).

Measured again with computer voices: the phrase check has no faults, first sound after a request 0.82 to 0.89 s, stops
when interrupted in 0.28 to 0.33 s (slower than before, so that a cough does not stop it). All 387 sentences:
**366 right, 21 wrong, 0 unsafe.** The rules were corrected with these sentences, so this is no longer a fair test.
With strong echo or from far away, Whisper `tiny` still fails often; it then mostly asks again.

## A fault found and fixed

This build of Qwen3 always starts by thinking. With thinking switched off it wrote its thoughts into the answer
("Okay, the user is asking..."), and they were spoken. Real thinking took 5 to 12 seconds and often never ended.
Qwen is now held to one short field of JSON, after two example answers. It then answers in about 0.3 seconds.

## Languages

- **English**: listening, answering and speaking.
- **Kannada and Hindi**: not offered as a voice. Whisper `tiny` was not tested on them and this computer has no
  voice for them. Kannada is offered for reading, on every page.

## If something is missing

The assistant page names what is missing (Ollama, the model, or the voice). Another model is used only if somebody sets
`VIGILIA_VOICE_LLM`, and the page shows its name. Nothing is swapped silently.

## The pet

The assistant has a face: a drawn pet (dog, cat, rabbit, parrot or owl), chosen and named in Settings. It shows only
what the assistant is doing: listening, thinking or speaking. It decides nothing, calls nobody and never opens the
microphone by itself, and everything it shows is also written beside it. It sits in a corner of each page and can be dragged or
made small. It is not on the journey and help pages; there is a plain "Ask VIGILIA" button instead. Code:
`web/src/ui/pets.js`, `web/src/ui/pet-moods.js`, `web/src/ui/dock.js`.

## The spoken check-in

On the local copy, in English, the journey page can say its own question aloud, for example: "You left your route and started
running. Are you okay?" The words come from the page's state, never from Qwen. The service only writes the answer down
(message `checkin`), and the page matches it with fixed patterns, help first. An unclear answer is asked once more, then the
buttons decide. A spoken call for help opens the options; sending needs a press. Discreet mode, chosen before a journey, is text and
vibration only. An older running service speaks the question but does not listen: restart VIGILIA once.

## Better listening and other voices (28 Dec 2026)

14 sentences by the Windows voice, three noise draws each, cut as the service cuts them. Words wrong:

| Recogniser | Clean | Fast | Noise | Far with echo | One sentence takes |
| --- | --- | --- | --- | --- | --- |
| Whisper `tiny`, processor | 8% | 14% | 50% | 82% | 0.16 s |
| Whisper `large-v3-turbo`, graphics card (in use) | 5% | 5% | 7% | 24% | 0.14 s |

Turbo needs about 4 s on the processor, so without a working graphics card `tiny` takes over by itself (`voice/hearing.py`).
Computer voice and made-up noise only: real people and rooms have not been tested. The 387 sentences, typed, gave 366 right,
21 wrong, 0 unsafe.

| Voice | Speed here | Result |
| --- | --- | --- |
| Windows (in use) | First sound of an answer after 0.8 s | Quick but flat |
| Kokoro 82M, 8 bit, processor | About 0.45 s for a second of speech; first sound after 3.5 s | Not in use: too slow in this form. `VIGILIA_VOICE=kokoro` tries it |
| Qwen3-TTS 1.7B, graphics card | About 1.2 s for a second of speech, no streaming in its package | Not in use: too slow for talk |

Qwen3-TTS can learn one voice, only from its Base model (4.54 GB more) and from recordings of a person who agrees. Its
guide does not say whether control of the feeling survives. Nothing was trained.

## Live talk with Gemini (28 Dec 2026)

For everyday conversation only (`voice/gemini.py`). It needs the owner's own key and internet, and is off until a press.

| Question | Answer |
| --- | --- |
| What goes to Google | The microphone and typed words while it is on, the first name, the time, the page and the weather |
| What does not | Names of contacts, positions, places that were found, and anything about a journey |
| When it is not offered | On journey and help pages, during a journey, while help is asked for, and without a key |
| Words of danger | Whisper on this computer listens beside it with the usual fixed rules. It ends the talk and opens the help options. The words have then already gone to Google |
| Steps in the app | The same closed list, checked by the service and again by the page. Whatever has an effect still needs a press |
| False claims | When the written form of its speech claims an action, help or safety, the rest is not played and a correction is shown. The first words may already have been heard |
| The key | Read by the service from `voice/gemini-key.txt`. The page never gets it |

Tested against a stand-in for Google on this computer. Google recognised the owner's key on 28 December but refused because the
account has no prepaid credit, so no talk with the real Gemini has been tested, nor its Kannada.
