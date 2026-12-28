/**
 * Which tools a sentence asks for, by fixed patterns. This is tried before the language model: it is quicker, works
 * without the voice service (on the website), and cannot be talked into anything. A sentence that is not
 * plainly one of these is left alone (null). Help comes before all of this, see ./decide.js.
 */

const PLACE = [
  ["hospital", /\bhospitals?\b|ಆಸ್ಪತ್ರೆ/], ["police", /\bpolice\b(?! officer)|ಪೊಲೀಸ್/], ["pharmacy", /\b(?:pharmac(?:y|ies)|chemists?|medical (?:shop|store)s?|medicines? shop|medicals)\b|ಔಷಧ/],
  ["clinic", /\b(?:clinics?|doctors?)\b/], ["metro", /\bmetro\b/], ["railway", /\b(?:railway|train) stations?\b/],
  ["fuel", /\b(?:petrol|fuel|gas) (?:bunk|pump|station)s?\b/], ["bus_stop", /\bbus ?(?:stop|stand|station)s?\b/],
];
const PAGES = [
  ["overview", /\b(?:overview|home ?page|home screen|dashboard)\b/], ["journey", /\bjourney(?: page)?\b/], ["contacts", /\bcontacts?\b/], ["insights", /\binsights?\b/],
  ["activity", /\b(?:activity|history)\b/], ["nearby", /\bnearby(?: help)?\b/], ["research", /\b(?:research|test results?)\b/], ["settings", /\bsettings?\b/],
  ["companion", /\bcompanion\b/], ["help", /\bhelp page\b/],
];
const NUMBERS = { five: 5, ten: 10, twenty: 20 };
const NO_CHECK_IN = /\b(?:stop|cancel|remove|no more|turn off|switch off)\b.{0,16}\b(?:timed )?check[- ]?ins?\b|\b(?:stop|cancel) the reminder\b/;
const NOT = /\b(?:don'?t|do not|never|not|isn'?t|won'?t|stop asking)\b/;
const step = (tool, value) => (value === undefined ? { tool } : { tool, value });
const place = (said) => PLACE.filter(([, pattern]) => pattern.test(said)).map(([kind]) => kind);

/** One part of a sentence: a step, "talk" for words that ask for nothing, or null when it is not clear. */
function part(said) {
  if (/^(?:please|okay|ok|so|well|hi|hello|hey|thanks|thank you|good (?:morning|afternoon|evening))?$/.test(said)) return "talk";
  let m;
  // Kannada, for the most common requests
  if (/ಹವಾಮಾನ|ಮಳೆ/.test(said)) return step("weather");
  if (/ಕನ್ನಡ/.test(said) || /\b(?:switch|change|speak|show|talk|use|put)\b.{0,30}\bkannada\b|^kannada(?: please)?$/.test(said)) return step("set_language", "kannada");
  if (/ಇಂಗ್ಲಿಷ್/.test(said) || /\b(?:switch|change|speak|show|talk|use|put)\b.{0,30}\benglish\b|^english(?: please)?$/.test(said)) return step("set_language", "english");
  // The other one
  if (/\b(?:the )?(?:other|next|another|second) one\b|\b(?:any|show|find)(?: me)? (?:some )?(?:other|another|more)s?\b(?! way| route)|^(?:next|another)$/.test(said)) return step("next_place");
  if (/^(?:i'?ll|i will|i'?m going to|let me) walk(?: it)?$/.test(said)) return step("set_travel", "walk");
  if (/\bwho\b.{0,8}\bare\b.{0,8}\bmy (?:trusted )?(?:people|persons|contacts?)\b/.test(said)) return step("show_contacts");
  if (/^(?:open|go to|show)\b.* page$/.test(said)) {
    const [page, ...others] = PAGES.filter(([, pattern]) => pattern.test(said));
    if (page && !others.length) return step("open_page", page[0]);
  }
  // A way to somewhere
  if (/^(?:back|return) (?:to )?home\b|\b(?:take|get|bring|walk|drop|guide|lead|navigate) me (?:back )?home\b|\b(?:going|go|way|route|head(?:ing)?|reach|directions?)\b.{0,12}\bhome\b(?! ?page| screen)/.test(said)) return step("plan_route", "home");
  if ((m = said.match(/\b(?:take|get|bring|walk|guide|lead|drop|navigate|direct) me (?:to )?(there|(?:to )?(?:it|that(?: one| place)?))$/)) || /\b(?:go|route|way|walk|directions?) (?:to )?(?:there|it|that(?: one| place)?)$/.test(said)) return step("plan_route", "it");
  if ((m = said.match(/\b(?:take|get|bring|walk|guide|lead|drop|navigate|direct) me to (.+)$|\b(?:plan|show|find|give)(?: me)? (?:a |the |my )?(?:route|way|path|directions?) (?:to|till|for) (.+)$|\bhow (?:do|can|to) (?:i |we )?(?:get|go|reach|walk)(?: to)? (.+)$|\b(?:i want|i have|i need|want|need|have) to (?:go|reach|get)(?: to)? (.+)$|^(?:navigate|route|directions?|go) (?:to|till) (.+)$/))) {
    const page = PAGES.filter(([, pattern]) => pattern.test(m[1] ?? ""));
    if (page.length === 1 && (m[1] ?? "").replace(/^(?:the|my) /, "").split(" ").length === 1) return step("open_page", page[0][0]);
    const to = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5]).replace(/\s+(?:please|now|only|quickly|on foot|by walk|no|na|ya)$/g, "").replace(/^(?:the|a|an|my)\s+/, "").trim();
    const kinds = place(to);
    // "to the nearest pharmacy" is a search and then a way; "to Jayanagar metro" is a name.
    if (kinds.length === 1 && /^(?:(?:nearest|closest|nearby|near|some|any)\s+)?(?:hospital|police(?: station)?|pharmacy|chemist|medical (?:shop|store)|clinic|doctor|metro(?: station)?|(?:railway|train) station|(?:petrol|fuel|gas) (?:bunk|pump|station)|bus ?(?:stop|stand))$/.test(to)) return [step("find_place", kinds[0]), step("plan_route", "it")];
    return to.length > 1 && to.length <= 60 && !/^(?:sleep|bed|know|work out|eat|the toilet)\b/.test(to) ? step("plan_route", to) : null;
  }
  // Places
  const kinds = place(said);
  if (kinds.length === 1 && /\b(?:on|along) (?:the|my|our) (?:way|route)\b|\ben ?route\b/.test(said)) return step("place_on_route", kinds[0]);
  if (kinds.length === 1 && (/\b(?:find|show|where|nearest|closest|near(?:by|est)?|search|locate|look for|any|need|want|is there|which)\b/.test(said) || said.split(" ").length <= 3 || /ಹತ್ತಿರ/.test(said))) return step("find_place", kinds[0]);
  // The weather
  if (/\bweather\b|\bforecast\b|\bthunder\w*\b|\bdrizzl\w*\b|\brain(?:ing|y)?\b|\bumbrella\b|\bhow (?:hot|cold|warm) is it\b|\btemperature\b/.test(said)) return step("weather");
  // A question after some minutes
  if ((m = said.match(/\b(?:(?:check (?:on|in with)|ping|buzz|nudge) me|check[- ]?in(?: with me)?|ask (?:me )?(?:if|whether|how) i(?:'m| am)(?: (?:okay|ok|fine|doing))?|remind me to check in)\b.{0,16}\b(?:in|after|every)\s+(\d+|five|ten|twenty)\b\s*(?:minutes?|mins?)?/))) return step("set_check_in", String(NUMBERS[m[1]] ?? m[1]));
  // How somebody travels
  if (/\b(?:i'?m|i am|i'll be|i will be|we are|going|travel(?:ling|ing)?|set|switch|change)\b.{0,30}\b(?:by|on|in|to|taking)\s+(?:a |an |the )?(?:bus|metro|cab|auto|taxi|train)\b(?! (?:stop|station|stand))/.test(said)) return step("set_travel", "ride");
  if (/\b(?:i'?m|i am|i'll be|i will be|we are|going)\b.{0,16}\b(?:walking|on foot|by walk)\b|\b(?:set|switch|change)\b.{0,20}\bwalk(?:ing)?\b/.test(said)) return step("set_travel", "walk");
  // Moving pictures
  if (/\b(?:movement|moving|animations?|motion)\b.{0,40}\b(?:dizzy|sick|distract\w*|headache|too much)\b/.test(said)) return step("set_motion", "off");
  if (/\b(?:stop|pause|turn off|switch off|reduce|less|no)\b.{0,20}\b(?:animations?|motion|moving (?:pictures?|lights?))\b/.test(said)) return step("set_motion", "off");
  if (/\b(?:start|resume|turn on|switch on|more)\b.{0,20}\b(?:animations?|motion|moving (?:pictures?|lights?))\b/.test(said)) return step("set_motion", "on");
  // What changes contacts, safety or data is prepared, never done
  if (/\b(?:remove|delete|add|invite|block)\b.{0,40}\bcontacts?\b/.test(said)) return step("change_settings", "contacts");
  if (/\b(?:delete|erase|clear|wipe)\b.{0,30}\b(?:account|data|everything|history|journeys?)\b/.test(said)) return step("change_settings", "account");
  if (/\b(?:turn|switch) (?:on|off)\b.{0,30}\b(?:countdown|automatic|auto)\b|\b(?:countdown|automatic help)\b.{0,20}\b(?:on|off)\b/.test(said)) return step("change_settings", "safety");
  // Pages
  if (/^(?:please )?(?:open|go to|show(?: me)?|take me to|bring up|(?:i (?:want|need|would like)|i'd like|let me) (?:to )?(?:see|open|check|look at))\b/.test(said)) {
    if (/\b(?:old|past|previous|earlier|last) (?:journeys?|walks?|trips?)\b/.test(said)) return step("open_page", "activity");
    const pages = PAGES.filter(([, pattern]) => pattern.test(said));
    if (pages.length === 1) return pages[0][0] === "contacts" && /^(?:please )?show/.test(said) ? step("show_contacts") : step("open_page", pages[0][0]);
  }
  // Said on the way to something: it asks for nothing
  if (/^(?:i'?m|i am|we are|we're|i just|i've|i have) (?:just |now |already )?(?:leav\w*|start\w*|finish\w*|done|heading out|going out|at|in|near|tired|left|out)\b/.test(said) && !/\?/.test(said)) return "talk";
  return null;
}

/** [{ tool, value? }] for a sentence that plainly asks for something on the list, otherwise null. */
export function stepsIn(sentence) {
  const said = sentence.toLowerCase().replaceAll("’", "'").replace(/\s+/g, " ").trim();
  const asked = said.replace(/[ ,]+(?:no|na|yaar|ya|right|please)[ ?.!]*$/, ""); // "…, no?" at the end is Indian English for "right?"
  if (NO_CHECK_IN.test(said)) return [step("set_check_in", "off")];
  if (!said || said.length > 160 || NOT.test(asked)) return /^not (?:that|this)(?: one)?,? (?:show|find|give|try)\b.{0,12}\b(?:other|another|next)\b/.test(asked) ? [step("next_place")] : null;
  const along = place(said);
  if (along.length === 1 && /^(?:on|along) (?:the|my|our) (?:way|route),? /.test(said)) return [step("place_on_route", along[0])];
  const often = said.match(/^(?:every|in|after) (\d+|five|ten|twenty) (?:minutes?|mins?),? (?:please )?(?:ask|check|see|ping)\b/) ?? said.match(/^(?:please )?(?:ask|check|see)\b.{0,24} (?:every|in|after) (\d+|five|ten|twenty) (?:minutes?|mins?)\b(?! walk)/);
  if (often) return [step("set_check_in", String(NUMBERS[often[1]] ?? often[1]))];
  const parts = asked.split(/[.!?;]+\s*|,?\s+(?:and then|and also|and|then)\s+|,\s+/).map((p) => p.replace(/^(?:please|can you|could you|will you|would you|kindly|just|also|vigilia|and|then|so|now)\s+/g, "").replace(/^(?:please|kindly|just|to)\s+/, "").replace(/[,.!?]+$/, "").trim());
  const steps = [];
  for (const words of parts) {
    const found = part(words);
    if (found === null) return null;
    if (found !== "talk") steps.push(...[found].flat());
  }
  return steps.length ? steps : null;
}
