/**
 * What a spoken answer to "Are you okay?" means, by fixed patterns only; no model takes part. Whatever is
 * not clear is null: the question is put once more, and it is never taken for "okay". An answer that asks
 * for help only opens the help options. Sending and sharing always need a press.
 */

const NOT = /\b(?:not|no|never|nobody|don'?t|isn'?t|aren'?t|wasn'?t|can'?t|won'?t|cannot|but|or)\b/;
const FOLLOWED = /\b(?:follow(?:s|ing|ed)?|stalk\w*|chas(?:es|ing|ed)|(?:man|men|someone|somebody|guy|person) (?:is )?behind me)\b/;
const NOBODY = /\b(?:nobody|no one|not|isn'?t|aren'?t)\b.{0,24}\b(?:follow|stalk|chas|behind)/;
const HELP = /\b(?:help|emergency|sos|danger\w*|unsafe|scared|afraid|hurt|bleeding|injured|attack\w*|threaten\w*|police|ambulance|one one two|112|save me)\b/;
const NO_HELP = /\bhelp\b.{0,8}\bnot (?:needed|required|necessary)\b|\b(?:not|no|don'?t|without|any)\b.{0,16}\b(?:help|emergency|danger|police|ambulance|hurt|scared|afraid)\b/;
const NOT_OKAY = /\bnot (?:really |very |so |feeling )?(?:okay|ok|fine|good|alright|all right|safe|well)\b|^no[.,! ]*$/;
const OKAY = /^(?:(?:yes|yeah|yep|ya|yup|hi|hey|vigilia|oh)[ ,.!]*)*(?:(?:i am|i'm|im|all|everything is|everything's|it's|we are|we're)\s+)?(?:totally |perfectly |just |very |doing )?(?:okay|ok|fine|good|alright|all right|safe|well)\b(?:[ ,.!]+(?:thanks|thank you|vigilia|now|here|really))*[ .,!]*$/;
const YES = /^(?:yes|yeah|yep|yup|ya)(?:[ ,.!]+(?:yes|yeah|i am|thanks|thank you))*[ .,!]*$/;
const REASONS = {
  bus: /\b(?:bus|metro|train|catch(?:ing)?)\b/,
  exercise: /\b(?:exercis\w*|jog\w*|work(?:ing)? ?out|training|for a run|going running|just running)\b/,
  "other-way": /\b(?:another|other|different|new|longer) (?:way|route|road|path|street)\b|\bshort ?cut\b|\bdetour\b/,
  waiting: /\bwait(?:ing)?\b/,
};
/** A question is not an answer, whatever words are in it. */
const QUESTION = /\?\s*$|^(?:which|what|where|who|whose|why|when|how|am i|are you|is (?:it|he|she|that|this|there)|do|does|did|can|could|should)\b/;
const MOST_WORDS = 14;

/** "following", "help", "okay", one of the reasons ("bus", "exercise", "other-way", "waiting"), or null. */
export function meaning(sentence) {
  const said = sentence.toLowerCase().replaceAll("’", "'").replace(/\s+/g, " ").trim();
  if (!said) return null;
  if (FOLLOWED.test(said) && !NOBODY.test(said)) return "following";
  if (NOT_OKAY.test(said)) return "help";
  if (HELP.test(said) && !NO_HELP.test(said)) return "help";
  if (NOT.test(said) || QUESTION.test(said) || said.split(" ").length > MOST_WORDS) return null;
  const reasons = Object.keys(REASONS).filter((name) => REASONS[name].test(said));
  if (reasons.length) return reasons.length === 1 ? reasons[0] : null;
  return OKAY.test(said) || YES.test(said) ? "okay" : null;
}
