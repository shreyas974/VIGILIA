import { say } from "./strings.js";
export const CLIP_KEYS = Object.freeze(["guide.intro","say.home","say.walk","say.contacts","say.nearby","say.activity","say.settings","message.done","message.choose","message.notUnderstood","message.tapRequired","emergency.read"]);
export const CLIPS = new Map(CLIP_KEYS.map(key => [say("en",key),`/audio/guide/${key}.mp3`]));
export const clipFor = (text) => CLIPS.get(text);
