/**
 * Questions the Guide answers itself, without any network or model: about the checked readings (weather,
 * daylight, what is new; the words come from companion/facts.js) and about VIGILIA in its own fixed
 * words. And "where is …": things on the pages it can point at (companion/pointers.js). Phrases in English
 * match from the start of a word, Kannada anywhere, as in intents.js.
 */

/** Asked about the readings, or answered with `answer.<topic>` of strings.js. */
export const READ_TOPICS = Object.freeze(["weather", "walk", "light", "now"]);
export const OWN_TOPICS = Object.freeze(["you", "private", "checkin", "requests"]);
export const TOPICS = Object.freeze([...READ_TOPICS, ...OWN_TOPICS]);

/** The more special question first. */
export const QUESTIONS = Object.freeze([
  ["requests", {
    en: ["who sees", "who will see", "who gets my", "who gets the", "who can see my", "what happens when i ask for help", "what happens if i ask for help", "how do help requests", "how does a help request", "are alerts", "alerts sent", "alerts really sent"],
    kn: ["ಯಾರಿಗೆ ಕಾಣ", "ಯಾರು ನೋಡ", "ಸಹಾಯ ವಿನಂತಿ ಎಂದರೆ"],
  }],
  ["checkin", {
    en: ["how do check in", "how do checkin", "how does a check in", "how does the check in", "how does checking in", "what is a check in", "what are check ins", "if i don t answer", "if i do not answer", "if i stay silent", "if i can t answer", "if i cannot answer"],
    kn: ["ಚೆಕ್ ಇನ್ ಹೇಗೆ", "ಚೆಕ್ ಇನ್ ಎಂದರೆ", "ಉತ್ತರಿಸದಿದ್ದರೆ", "ಉತ್ತರ ಕೊಡದಿದ್ದರೆ"],
  }],
  ["private", {
    en: ["private", "my privacy", "about privacy", "are you recording", "do you record", "recording me", "record me", "record my voice", "listening to me", "who can hear", "safe to talk", "what happens to my voice", "my data go", "my voice go"],
    kn: ["ಖಾಸಗಿ", "ಗೌಪ್ಯ", "ರೆಕಾರ್ಡ್", "ನನ್ನ ಧ್ವನಿ ಎಲ್ಲಿ"],
  }],
  ["you", {
    en: ["what can you do", "who are you", "what are you", "what do you do", "how can you help", "how do you help", "what is vigilia", "what is this app", "what can i say", "what can i ask", "what is your name", "what s your name", "tell me about yourself"],
    kn: ["ನೀನು ಯಾರು", "ನೀವು ಯಾರು", "ಏನು ಮಾಡಬಲ್ಲ", "ಏನು ಮಾಡುತ್ತೀ", "ಏನು ಕೇಳಬಹುದು", "ಏನು ಹೇಳಬಹುದು", "ನಿಮ್ಮ ಹೆಸರೇನು", "ನಿನ್ನ ಹೆಸರೇನು"],
  }],
  ["walk", {
    en: ["good time to walk", "good time for a walk", "good for a walk", "nice for a walk", "should i walk", "should i go", "can i walk now", "can i go out", "is it safe", "safe to walk", "ok to walk", "okay to walk"],
    kn: ["ನಡೆಯಬಹುದ", "ನಡೆಯಲು ಒಳ್ಳೆ", "ಹೊರಗೆ ಹೋಗಬಹುದ", "ಸುರಕ್ಷಿತವ"],
  }],
  ["light", {
    en: ["get dark", "gets dark", "getting dark", "dark outside", "is it dark", "sunset", "sunrise", "sun set", "sun go down", "sun rise", "sun come up", "daylight", "what time is it", "what s the time", "what is the time"],
    kn: ["ಕತ್ತಲಾಗ", "ಕತ್ತಲಾಗಿ", "ಸೂರ್ಯಾಸ್ತ", "ಸೂರ್ಯೋದಯ", "ಹಗಲು ಬೆಳಕು", "ಸಮಯ ಎಷ್ಟು", "ಗಂಟೆ ಎಷ್ಟು"],
  }],
  ["weather", {
    en: ["weather", "rain", "umbrella", "temperature", "how hot", "how cold", "hot outside", "cold outside", "sunny", "cloudy", "storm", "thunder", "windy", "wind speed", "how much wind", "foggy", "misty", "humid", "forecast"],
    kn: ["ಹವಾಮಾನ", "ಮಳೆ", "ಛತ್ರಿ", "ಬಿಸಿಲು", "ಚಳಿ", "ಗಾಳಿ", "ಗುಡುಗು", "ಮಂಜು", "ತಾಪಮಾನ"],
  }],
  ["now", {
    en: ["what is new", "what s new", "whats new", "anything new", "what is happening", "what s happening", "alerts", "any alert", "any news", "right now", "what should i know", "anything i should know", "read the screen", "read this to me", "read it to me", "read the page"],
    kn: ["ಹೊಸದೇನು", "ಏನು ಹೊಸದು", "ಏನಾಗುತ್ತಿದೆ", "ಎಚ್ಚರಿಕೆಗಳು", "ಸದ್ಯದ ಸ್ಥಿತಿ", "ಓದಿ ಹೇಳ"],
  }],
]);

/** Somebody looks for something … */
export const FINDING = Object.freeze({
  en: ["where", "how do i", "how can i", "how to", "find the", "find my", "show me how", "point to", "point at"],
  kn: ["ಎಲ್ಲಿ", "ಹೇಗೆ", "ತೋರಿಸ"],
});
/** … that is on this list: keys of POINTERS in companion/pointers.js. */
export const THINGS = Object.freeze([
  ["addContact", { en: ["add a contact", "add contact", "add a person", "add people", "add someone", "add my", "invite"], kn: ["ಸಂಪರ್ಕ ಸೇರಿಸ", "ಯಾರನ್ನಾದರೂ ಸೇರಿಸ", "ಆಹ್ವಾನಿಸ"] }],
  ["startWalk", { en: ["start a walk", "start my walk", "start walking", "start the walk", "begin a walk", "start a session"], kn: ["ನಡಿಗೆ ಆರಂಭಿಸ", "ನಡಿಗೆ ಶುರು", "ನಡಿಗೆ ಪ್ರಾರಂಭಿಸ"] }],
  ["checkIn", { en: ["set a check in", "set the check in", "choose the check in", "check in time", "set a reminder", "set a time"], kn: ["ಚೆಕ್ ಇನ್ ಸಮಯ", "ಜ್ಞಾಪನೆ ಇಡ"] }],
  ["myArea", { en: ["set my area", "type my area", "choose my area", "change my area"], kn: ["ನನ್ನ ಪ್ರದೇಶ"] }],
  ["language", { en: ["change the language", "change language", "switch language", "language button", "language"], kn: ["ಭಾಷೆ"] }],
  ["theme", { en: ["dark mode", "light mode", "dark theme", "light theme", "change the theme", "change the colour", "change the color"], kn: ["ಥೀಮ್"] }],
  ["petName", { en: ["name my pet", "rename", "change my pet", "change the pet", "choose a pet", "choose my pet", "pet s name", "change the name of"], kn: ["ಪ್ರಾಣಿಯ ಹೆಸರು", "ಪ್ರಾಣಿ ಬದಲಿಸ"] }],
  ["graphics", { en: ["graphics", "turn off 3d", "switch off 3d", "stop the 3d", "turn off the 3d", "switch off the 3d", "save battery"], kn: ["ಗ್ರಾಫಿಕ್ಸ್", "3d"] }],
  ["weatherSwitch", { en: ["turn off the weather", "switch off the weather", "turn the weather off", "switch the weather"], kn: ["ಹವಾಮಾನ ನಿಲ್ಲಿಸ", "ಹವಾಮಾನ ಆಫ್"] }],
  ["exportData", { en: ["download my data", "export my data", "copy of my data", "get my data"], kn: ["ನನ್ನ ಮಾಹಿತಿ ಡೌನ್ಲೋಡ್", "ನನ್ನ ಡೇಟಾ"] }],
  ["signOut", { en: ["sign out", "log out"], kn: ["ಸೈನ್ ಔಟ್", "ಲಾಗ್ ಔಟ್"] }],
  ["deleteAccount", { en: ["delete my account", "delete the account", "close my account"], kn: ["ಖಾತೆ ಅಳಿಸ"] }],
  ["walkSignal", { en: ["walk signal", "walking signal"], kn: ["ನಡಿಗೆ ಸಂಕೇತ"] }],
  ["readings", { en: ["the readings", "the weather panel", "the weather numbers"], kn: ["ಹವಾಮಾನದ ಅಂಕಿ"] }],
]);
/** A plain order ("open …", "show my …") is about a screen, not a question. */
export const ORDER = /^ (?:open|start|begin|go to|take me|show my|show me my)\b/;
