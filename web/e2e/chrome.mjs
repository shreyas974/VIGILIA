// The Chrome executable for the headless scripts: $CHROME if set, else `google-chrome` on Linux,
// the usual install locations on Windows and macOS.

import { existsSync } from "node:fs";
import { join } from "node:path";

export function defaultChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  if (process.platform === "win32") {
    const roots = [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean);
    return roots.map((root) => join(root, "Google", "Chrome", "Application", "chrome.exe")).find(existsSync) ?? "chrome.exe";
  }
  if (process.platform === "darwin") return "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  return "google-chrome";
}
