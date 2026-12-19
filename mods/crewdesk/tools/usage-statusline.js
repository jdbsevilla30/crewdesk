// Claude Code status line for Crewdesk's usage bars.
// Claude Code pipes its status JSON to this script; for claude.ai plans it carries
//   rate_limits: { five_hour: { used_percentage, resets_at }, seven_day: { used_percentage, resets_at } }
// We save just those numbers to usage.json (nothing else from the session; where: see below) and print a short
// line for Claude Code's own status bar. Its two labels follow the Herdr layout being shown: the theme's words for
// "5h" and "week" (shared "crewdesk.themes"[layout].words), else those.
// Setup (~/.claude/settings.json), with your own path:
//   "statusLine": { "type": "command", "command": "node <home>/.config/herdr-app/mods/crewdesk/tools/usage-statusline.js" }
const fs = require("fs");
const path = require("path");
const os = require("os");

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => { raw += d; });
process.stdin.on("end", () => {
  let input = {};
  try { input = JSON.parse(raw); } catch { /* not JSON: print nothing useful */ }
  const rl = input.rate_limits;
  const pick = (w) => (w && typeof w.used_percentage === "number" ? { used: w.used_percentage, resets_at: w.resets_at ?? null } : null);
  const five = pick(rl?.five_hour);
  const week = pick(rl?.seven_day);

  if (five || week) {
    // Windows: %LOCALAPPDATA%\Crewdesk. macOS/Linux (also an SSH machine): $XDG_STATE_HOME/crewdesk, else ~/.local/state/crewdesk.
    // The Usage panel reads both places on every machine Herdr is connected to.
    const dir = process.platform === "win32"
      ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Crewdesk")
      : path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), ".local", "state"), "crewdesk");
    const file = path.join(dir, "usage.json");
    try {
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ five_hour: five, seven_day: week, at: Date.now() }));
      fs.renameSync(tmp, file);
    } catch { /* the status line must never fail */ }
  }

  // the labels: the shown layout's theme words, else plain
  let words = {};
  try {
    const shared = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".config", "herdr-app", "shared.json"), "utf8"));
    words = shared?.["crewdesk.themes"]?.[shared?.layout]?.words ?? {};
  } catch { /* plain labels */ }
  const left = (w) => `${Math.max(0, Math.round(100 - w.used))}%`;
  const parts = [];
  if (five) parts.push(`${words["5h"] ?? "5h"} ${left(five)}`);
  if (week) parts.push(`${words["week"] ?? "week"} ${left(week)}`);
  const model = input.model?.display_name;
  process.stdout.write([model, parts.join(" · ")].filter(Boolean).join("  ·  "));
});
