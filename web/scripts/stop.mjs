// Stops the VIGILIA that start.mjs started on this computer, and nothing else (STOP_VIGILIA.cmd).
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { PID_FILE, output } from "./start.mjs";

const pid = existsSync(PID_FILE) ? Number(readFileSync(PID_FILE, "utf8")) : 0;
const command = pid ? output(process.platform === "win32" ? `powershell -NoProfile -Command "(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine"` : `ps -o command= -p ${pid}`) : "";
if (!command.includes("start.mjs")) { // never a program that only has the same number
  console.log("VIGILIA was not started from START_VIGILIA.cmd, or it has already stopped.");
  if (pid) rmSync(PID_FILE, { force: true });
} else {
  if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
  else process.kill(pid, "SIGINT");
  rmSync(PID_FILE, { force: true });
  console.log("VIGILIA has stopped. Practice accounts and requests are gone.");
}
