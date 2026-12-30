/**
 * What a sentence is, in this order, and always without the language model:
 *   help       words of danger. They open the help options at once.
 *   clarify    help and "no help" together ("I don't need help", "ಸಹಾಯ ಬೇಡ"): the help options open and the person is
 *              asked which they meant; nothing is decided from the words
 *   answer     a clear answer to a check-in that is waiting (../session/check-answers.js)
 *   hush       "stop", "never mind"
 *   thanks     "thank you": a short fixed reply
 *   memory     "remember this", "what do you remember"
 *   yes        a spoken yes to something that needs a press
 *   steps      tools (./commands.js)
 *   request    a fixed question about VIGILIA itself (./requests.js)
 *   open       anything else. Only this may go to the language model.
 */

import { contradicts, meaning } from "../session/check-answers.js";
import { stepsIn } from "./commands.js";
import { memoryIn } from "./memory.js";

/** "Following a recipe", "stop following my walk": nobody is behind them. */
const THING = /\b(?:follow|chas|stalk)\w* (?:my|an?|the|this|that|your)\b/i;
const YES = /^(?:yes|yeah|yep|ok|okay|sure|do it|go ahead|confirm|start it|send it|yes please|please do|start|haan|howdu)[ ,.!]*(?:please|start it|send it|do it|go ahead|please do|do)?[ .!]*$/i;

const THANKS = /^(?:(?:ok|okay|great|good)[ ,.!]+)?(?:thanks|thank you)(?: (?:so much|very much|a lot|vigilia))?[ .!]*$/i;
const HUSH = /^(?:(?:ok|okay|please|vigilia|enough|no|just|alright)[ ,.!]+)*(?:stop|stop it|stop talking|be quiet|quiet|hush|shut up|enough|never ?mind|cancel|cancel that|that's all|that is all|nothing)(?:[ ,]+(?:please|now|thanks|thank you|vigilia))*[ .!]*$/i;

/**
 * Another person, a vehicle, a door or the body in a sentence no fixed rule knew. The language model may miss that such
 * a sentence tells of danger, so its answer always comes with the help options in reach (./core.js).
 */
const OTHERS = /\b(?:he|she|him|they|them|man|men|woman|women|guys?|boys?|girls?|gang|group|fellows?|uncle|stranger|strangers|someone|somebody|people|persons?|driver|conductor|auto|cab|car|van|bike|scooter|friend|brother|sister|mother|father|child|kid|door|gate|alone|dark|pain\w*|sick|ill|dizzy|giddy|blood|head|chest|stomach|throat|leg|hand|knee|die|dying|dead|end|hiding|hide|stuck|lost|stole\w*|smoke|fire|burning|shaking|shivering|crying|footsteps?|behind|follow\w*|scared|afraid|fright\w*|nervous|panic\w*|unsafe|threat\w*)\b/i;
export const mayNeedHelp = (sentence) => OTHERS.test(sentence);
/** The model's own words can show that it understood worry which the sentence did not name. */
const WORRY = /\b(?:followed|following you|bothering|hurt|threat\w*|scared|afraid|worried|worrying|unsettling|uncomfortable|frightening|danger|unsafe|112|(?:feel|are you|be|somewhere|stay|get|keep you) (?:\w+ )?(?:safe|safer|safety)|to safety)\b/i;
export const soundsWorried = (reply) => WORRY.test(reply ?? "");

/**
 * @param recognise from ./requests.js
 * @param now { asked: a check-in is waiting, timed: one the person set themself, held: something waits for a press }
 */
export function decide(sentence, recognise, { asked = false, held = false, timed = false } = {}) {
  const request = recognise(sentence), meant = meaning(sentence);
  if ((request === "help" || meant === "help") && contradicts(sentence)) return { kind: "clarify" };
  if (asked) {
    if (meant === "following" || meant === "help" || request === "help") return { kind: "help" };
    if (meant) return { kind: "answer", meant };
    return { kind: "unclear" }; // a check-in waits: nothing else is guessed from it
  }
  if (request === "help" || (meant === "following" && !THING.test(sentence))) return { kind: "help" };
  if (timed && meant && meant !== "help") return { kind: "answer", meant };
  if (HUSH.test(sentence.trim().replaceAll("’", "'"))) return { kind: "hush" };
  if (THANKS.test(sentence.trim())) return { kind: "thanks" };
  const memory = memoryIn(sentence);
  if (memory) return { kind: "memory", ...memory };
  if (held && YES.test(sentence.trim())) return { kind: "yes" };
  const steps = stepsIn(sentence);
  if (steps) return { kind: "steps", steps };
  if (request) return { kind: "request", name: request };
  return { kind: "open" };
}
