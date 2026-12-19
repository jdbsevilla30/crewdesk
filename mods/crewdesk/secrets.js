// Crewdesk's credentials: the one place that reads, saves, checks and forgets them.
//
// Where they live: on THIS PC, the one running the Herdr window, in %LOCALAPPDATA%\Crewdesk\<name>.key, encrypted with
// Windows DPAPI for this Windows account. Never on an SSH machine: Crewdesk runs inside the Herdr app here, so every
// call to Linear or Discord is made from here, whatever machine a space is on, and remote agents need no key.
// Nothing here takes `on:` (exec, readTextFile and the Connect tab all stay local), and nothing here is tied to a
// space, tab or agent: closing spaces never touches a key; only Disconnect (forgetSecret) removes one.
//
//   readSecret(name)     decrypt in memory (null if none or not readable)
//   hasSecret(name)      is one saved? (the file exists; no decrypting)
//   connectSecret(name)  open the Connect tab on this PC (a space here, or a "Crewdesk setup" space made here)
//   forgetSecret(name)   delete it (callers confirm first)
//   ensureDataDir()      make %LOCALAPPDATA%\Crewdesk if it's missing; never touches what's in it
//   adoptLegacyKeys()    copy keys saved by Wayfarer (before Crewdesk) if Crewdesk has none; never moves or overwrites
// Names: "linear" (a Linear personal API key), "discord" (a Discord webhook URL), "deepseek" (a DeepSeek API key,
// used only to read the balance).
// Windows only for now (DPAPI): elsewhere secretsSupported() is false and the panels say so.
// Demo mode (demo.js) seals all of this off: no saved key is read, saved or deleted, and Linear's stands in as DEMO_KEY.
import { exec, home, appHome, readTextFile, spaces, run, window as win } from "herdr";
import { demoOn, DEMO_KEY } from "./demo.js";

export const SECRETS = {
  linear: { file: "linear.key", script: "linear-connect.ps1", tab: "Connect Linear" },
  discord: { file: "discord.key", script: "discord-connect.ps1", tab: "Connect Discord" },
  deepseek: { file: "deepseek.key", script: "deepseek-connect.ps1", tab: "Connect DeepSeek" },
};
// keys Wayfarer saved before Crewdesk existed (adoptLegacyKeys); DeepSeek came after
const LEGACY_NAMES = ["linear", "discord"];

export const secretsSupported = () => (win()?.platform ?? "windows") === "windows";
export const dataDir = () => `${home()}\\AppData\\Local\\Crewdesk`;
const keyFile = (name) => `${dataDir()}\\${SECRETS[name].file}`;
const script = (name) => `${appHome()}\\mods\\crewdesk\\tools\\${SECRETS[name].script}`;
const psq = (s) => `'${String(s).replace(/'/g, "''")}'`;

export async function ensureDataDir() {
  if (!secretsSupported()) return false;
  // -Force on a directory creates it (and parents) or does nothing if it's there; files inside are untouched
  const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
    `New-Item -ItemType Directory -Force -Path ${psq(dataDir())} | Out-Null`], { timeout: 15000 }).catch(() => null);
  return r?.code === 0;
}

export async function adoptLegacyKeys() {
  if (!secretsSupported()) return;
  const legacy = `${home()}\\AppData\\Local\\Wayfarer`;
  for (const name of LEGACY_NAMES) {
    const from = `${legacy}\\${SECRETS[name].file}`, to = keyFile(name);
    const ps = `if ((Test-Path -LiteralPath ${psq(from)}) -and -not (Test-Path -LiteralPath ${psq(to)})) { ` +
      `New-Item -ItemType Directory -Force -Path ${psq(dataDir())} | Out-Null; Copy-Item -LiteralPath ${psq(from)} -Destination ${psq(to)} }`;
    await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], { timeout: 15000 }).catch(() => {});
  }
}

export async function hasSecret(name) {
  if (demoOn()) return name === "linear";
  if (!secretsSupported()) return false;
  return Boolean(await readTextFile(keyFile(name)).catch(() => null));
}

export async function readSecret(name) {
  if (demoOn()) return name === "linear" ? DEMO_KEY : null;
  if (!secretsSupported()) return null;
  const ps = `$f = ${psq(keyFile(name))}; if (Test-Path -LiteralPath $f) { ` +
    "$s = Get-Content -LiteralPath $f | Select-Object -First 1 | ConvertTo-SecureString; " +
    "$b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); " +
    "[Runtime.InteropServices.Marshal]::PtrToStringBSTR($b); [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }";
  const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], { timeout: 20000 }).catch(() => null);
  return r?.code === 0 ? (r.stdout.trim() || null) : null;
}

export async function forgetSecret(name) {
  if (demoOn() || !secretsSupported()) return;
  await exec("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script(name), "-Forget"], { timeout: 20000 }).catch(() => {});
}

// The Connect tab must run here: its script path is this PC's, and the key it saves must be readable here. A tab opened
// without a target lands in the space being looked at, which may be on an SSH machine (the old "file not found").
export function connectSecret(name, extraArgs = []) {
  if (demoOn()) return;
  const s = SECRETS[name];
  const argv = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script(name), ...extraArgs];
  const local = spaces().find((x) => !x.machine && x.active) ?? spaces().find((x) => !x.machine);
  if (local) run("tab.new", { space: local.id, name: s.tab, argv });
  else run("space.new", { machine: "", name: "Crewdesk setup", tab: s.tab, argv });
}
