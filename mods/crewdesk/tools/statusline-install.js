// Crewdesk: put the usage status line on a machine (an SSH machine, or this one). The Usage settings' "Set up" button runs
// it there as `node -e <this file> <usage-statusline.js, base64>`, only after you click it, and it:
//   1. saves the status line script as ~/.crewdesk/usage-statusline.js
//   2. points Claude Code's status line at it in ~/.claude/settings.json, but ONLY if no status line is set yet (or it is
//      already a Crewdesk/Wayfarer one). Any other status line is left alone and reported. The old file is kept as
//      settings.json.before-crewdesk.
// Prints one line: OK | HAS_OTHER <command> | UNREADABLE | ERROR <message>
const fs = require("fs"), p = require("path"), os = require("os");
try {
  const dir = p.join(os.homedir(), ".crewdesk");
  const script = p.join(dir, "usage-statusline.js");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(script, Buffer.from(process.argv[process.argv.length - 1], "base64"));
  const f = p.join(os.homedir(), ".claude", "settings.json");
  let raw = null, o = {};
  try { raw = fs.readFileSync(f, "utf8"); o = JSON.parse(raw); } catch (e) {
    if (e.code !== "ENOENT") { console.log("UNREADABLE"); process.exit(0); }
  }
  const cur = String(o.statusLine?.command ?? "");
  if (o.statusLine && !cur.includes("usage-statusline")) { console.log(`HAS_OTHER ${cur}`); process.exit(0); }
  // forward slashes work in every shell Claude Code uses, Windows included
  o.statusLine = { type: "command", command: `node "${script.replace(/\\/g, "/")}"` };
  fs.mkdirSync(p.dirname(f), { recursive: true });
  if (raw != null) fs.writeFileSync(`${f}.before-crewdesk`, raw);
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(o, null, 2)}\n`);
  fs.renameSync(tmp, f);
  console.log("OK");
} catch (e) { console.log(`ERROR ${e.message}`); }
