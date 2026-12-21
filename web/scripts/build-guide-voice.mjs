// Generate deterministic, same-origin prompts, not a user's audio. Requires ffmpeg with libflite.
import { execFileSync } from "node:child_process";
import { mkdtempSync,mkdirSync,writeFileSync,rmSync } from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {CLIP_KEYS} from "../src/guide/spoken-clips.js";
import {say} from "../src/guide/strings.js";
const out=fileURLToPath(new URL("../audio/guide/",import.meta.url));
mkdirSync(out,{recursive:true});
const tmp=mkdtempSync(path.join(tmpdir(),"vigilia-prompts-"));
try {
 for(const key of CLIP_KEYS) {
   writeFileSync(path.join(tmp,"words.txt"),say("en",key).replaceAll("112","one one two"));
   // A relative name, run from the temporary folder: a Windows drive colon would break the filter options.
   execFileSync("ffmpeg",["-v","error","-y","-f","lavfi","-i","flite=textfile=words.txt:voice=slt","-codec:a","libmp3lame","-b:a","32k",path.join(out,`${key}.mp3`)],{cwd:tmp});
 }
} finally {rmSync(tmp,{recursive:true,force:true});}
