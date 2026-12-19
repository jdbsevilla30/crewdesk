// Usage limits (part "usage"): one row per AI service Crewdesk finds, on this computer and on every SSH machine Herdr
// is connected to. Rows appear by themselves when a service is found and stay away when it isn't; each can be hidden
// in the settings (click the strip: part "usage-setup", usagesetup.js).
//
//   Claude    5-hour and weekly limits left. Claude Code hands them to its status line; tools/usage-statusline.js saves
//             them to usage.json on the machine Claude runs on. Found when Claude is installed or a reading exists.
//   Codex     its primary (5-hour) and secondary (weekly) limits, read from the newest Codex session log
//             (~/.codex/sessions/**/rollout-*.jsonl, token_count events). Nothing to set up: found when Codex is.
//   DeepSeek  pay as you go, so a balance, not a limit: GET api.deepseek.com/user/balance with your key (Connect in the
//             settings; DPAPI-encrypted on this PC like the Linear key). Found when a key is saved. The bar is full at
//             your budget, else at the balance after your last top-up.
//
// Machines: tools/usage-probe.sh (macOS/Linux) or usage-probe.ps1 (Windows) runs read-only on each machine about once a
// minute (exec with `on:`), so agents on another PC count too. The newest reading of each service wins: limits belong
// to the account, not the machine. Readings go to shared "crewdesk.usage.readings" (no keys, no session content).
// A theme may rename the windows (words "5-hour"/"Weekly", short "5h"/"week") and ask for framed cards and a blinking
// low bar (look). The strip resizes its own block to fit the rows when it sits in a column.
import { div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, machines, readTextFile, appHome, shared, setShared, checking, layout, run, openOverlay, window as win } from "herdr";
import { frame, stop } from "./ui.js";
import { tr, look } from "./theme.js";
import { ago } from "./model.js";
import { readSecret, hasSecret, secretsSupported } from "./secrets.js";
import { demoOn } from "./demo.js";

export const READINGS = "crewdesk.usage.readings"; // { machines: { "<name>"|"": probe }, deepseek, at }
export const PREFS = "crewdesk.usage";             // { hidden: { codex: true }, budget: 20, high: 31.5 }
export const POKE = "crewdesk.usage.poke";         // set to Date.now() to ask the strip for a fresh reading
const PROBE_MS = 60000;
const DEEPSEEK_MS = 5 * 60000;
export const usagePrefs = () => ({ hidden: {}, budget: null, high: null, ...(shared(PREFS) ?? {}) });
export const saveUsagePrefs = (patch) => setShared(PREFS, { ...usagePrefs(), ...patch });

// ---- bytes, for handing scripts to other machines (no host helpers needed) ----
export function utf8(s) {
  const out = [];
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}
const utf16le = (s) => { const out = []; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); out.push(c & 255, c >> 8); } return out; };
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export function b64(bytes) {
  let o = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    o += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : "=") + (i + 2 < bytes.length ? B64[n & 63] : "=");
  }
  return o;
}

// ---- machines ----
const localWindows = () => (win()?.platform ?? "windows") === "windows";
export const toolPath = (name) => (localWindows() ? `${appHome()}\\mods\\crewdesk\\tools\\${name}` : `${appHome()}/mods/crewdesk/tools/${name}`);
export async function toolText(view, name) {
  view.tools = view.tools ?? {};
  if (view.tools[name] == null) view.tools[name] = (await readTextFile(toolPath(name)).catch(() => null)) ?? "";
  return view.tools[name];
}
// "unix" | "windows" | null (couldn't reach it); remembered per machine once known
export async function osOf(view, m) {
  if (!m) return localWindows() ? "windows" : "unix";
  view.osCache = view.osCache ?? {};
  if (view.osCache[m]) return view.osCache[m];
  const u = await exec("uname", ["-s"], { on: m, timeout: 15000 }).catch(() => null);
  let os = u?.code === 0 && u.stdout.trim() ? "unix" : null;
  if (!os) {
    const w = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", "$PSVersionTable.PSVersion.Major"], { on: m, timeout: 15000 }).catch(() => null);
    if (w?.code === 0) os = "windows";
  }
  if (os) view.osCache[m] = os;
  return os;
}
// Run a Windows PowerShell script on a machine: this PC runs the file; another machine gets it encoded on the command line
export async function runPs(view, m, name, timeout = 40000) {
  if (!m) return exec("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", toolPath(name)], { timeout });
  return exec("powershell", ["-NoProfile", "-NonInteractive", "-EncodedCommand", b64(utf16le(await toolText(view, name)))], { on: m, timeout });
}

function parseCodex(text) {
  let o;
  try { o = JSON.parse(text); } catch { return null; }
  const rl = o?.payload?.rate_limits ?? o?.rate_limits ?? o?.payload?.msg?.rate_limits ?? o?.msg?.rate_limits;
  if (!rl) return null;
  const at = Date.parse(o.timestamp ?? "") || null;
  const w = (x) => (x && typeof x.used_percent === "number" ? {
    used: x.used_percent, minutes: x.window_minutes ?? null,
    // newer Codex: resets_at (unix seconds); older: resets_in_seconds, counted from the event
    resets_at: x.resets_at ?? (x.resets_in_seconds != null && at ? Math.round(at / 1000 + x.resets_in_seconds) : null),
  } : null);
  const primary = w(rl.primary), secondary = w(rl.secondary);
  return primary || secondary ? { primary, secondary, at } : null;
}

export function parseProbe(text) {
  const out = { claude: null, codex: null, codexPresent: false, hasClaude: false, hasNode: false };
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("CLAUDE ")) {
      try { const u = JSON.parse(line.slice(7)); if (u && (!out.claude || (u.at ?? 0) > (out.claude.at ?? 0))) out.claude = u; } catch { /* half-written: next time */ }
    } else if (line.startsWith("CODEX ")) out.codex = parseCodex(line.slice(6));
    else if (line === "CODEX_PRESENT") out.codexPresent = true;
    else if (line === "HAS_CLAUDE") out.hasClaude = true;
    else if (line === "HAS_NODE") out.hasNode = true;
  }
  if (out.codex) out.codexPresent = true;
  if (out.claude) out.hasClaude = true;
  return out;
}

async function probe(view, m) {
  const os = await osOf(view, m);
  if (!os) return { error: "couldn't reach it" };
  const r = os === "unix"
    ? await exec("sh", ["-c", await toolText(view, "usage-probe.sh")], { on: m || undefined, timeout: 40000 })
    : await runPs(view, m, "usage-probe.ps1");
  return { ...parseProbe(r.stdout), os };
}

async function deepseek(view, force) {
  if (!secretsSupported() || !(await hasSecret("deepseek"))) { view.dsKey = null; return null; }
  const prev = shared(READINGS)?.deepseek;
  if (!force && prev?.balance != null && Date.now() - (prev.at ?? 0) < DEEPSEEK_MS) return prev;
  view.dsKey = view.dsKey ?? (await readSecret("deepseek"));
  if (!view.dsKey) return { connected: true, error: "couldn't read the saved key", at: Date.now() };
  try {
    const res = await fetch("https://api.deepseek.com/user/balance", { headers: { Authorization: `Bearer ${view.dsKey}`, Accept: "application/json" } });
    const body = await res.json().catch(() => null);
    if (!res.ok || !Array.isArray(body?.balance_infos)) {
      if (res.status === 401) view.dsKey = null;
      return { connected: true, error: res.status === 401 ? "DeepSeek refused the key (Connect again)" : `DeepSeek answered ${res.status}`, at: Date.now() };
    }
    const b = body.balance_infos.find((x) => x.currency === "USD") ?? body.balance_infos[0];
    const balance = Number(b?.total_balance ?? 0);
    return { connected: true, balance: Number.isFinite(balance) ? balance : 0, currency: b?.currency ?? "USD", available: body.is_available !== false, at: Date.now() };
  } catch {
    return { ...(prev ?? {}), connected: true, error: "couldn't reach DeepSeek", at: Date.now() };
  }
}

// One fresh reading of everything; the strip calls it every minute and when poked
export async function collectUsage(view, force = false) {
  if (checking() || view.collecting) return;
  if (demoOn()) { setShared(READINGS, demoReadings()); return; }
  view.collecting = true;
  try {
    const names = [null, ...machines().filter((m) => m.name && m.layout === "ready").map((m) => m.name)];
    const per = {};
    await Promise.all(names.map(async (m) => {
      try { per[m ?? ""] = { ...(await probe(view, m)), at: Date.now() }; }
      catch (e) { per[m ?? ""] = { error: String(e?.message ?? e).slice(0, 120), at: Date.now() }; }
    }));
    const prevDs = shared(READINGS)?.deepseek;
    const ds = await deepseek(view, force);
    setShared(READINGS, { machines: per, deepseek: ds, at: Date.now() });
    // the bar's "full" when no budget is set: the balance after the last top-up (it went up since the last reading)
    if (ds?.balance != null) {
      const p = usagePrefs();
      if (p.high == null || ds.balance > p.high || (prevDs?.balance != null && ds.balance > prevDs.balance)) saveUsagePrefs({ high: ds.balance });
    }
  } finally { view.collecting = false; }
}

export function usageInit(view, cx) {
  view.poked = shared(POKE) ?? null;
  const go = (cx, force) => cx.spawn(async (cx) => { await collectUsage(view, force); cx.notify(); });
  go(cx, false);
  cx.timer.every(PROBE_MS, (cx) => go(cx, false));
  // the settings' Refresh / Connect: a cheap look at one shared value, no redraw unless it changed
  cx.timer.every(2000, (cx) => {
    const p = shared(POKE) ?? null;
    if (p !== view.poked) { view.poked = p; go(cx, true); }
  });
}

// ---- what the rows show ----
const resetMs = (r) => (r == null ? null : typeof r === "number" ? (r < 1e12 ? r * 1000 : r) : Date.parse(r) || null);
function windowLeft(w, now) {
  if (!w || typeof w.used !== "number") return null;
  const resets = resetMs(w.resets_at);
  if (resets && resets <= now) return { left: 100, resets: null, reset: true };
  return { left: Math.max(0, Math.min(100, Math.round(100 - w.used))), resets, reset: false };
}
export function until(ms, now = Date.now()) {
  if (!ms) return "";
  const m = Math.max(0, Math.round((ms - now) / 60000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}
const clock = (ms) => (ms ? new Date(ms).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }) : "");
// a Codex window's names from its length: 300 min is the 5-hour one, 10080 the weekly one
function windowNames(minutes, fallback) {
  if (minutes === 300) return ["5h", "5-hour"];
  if (minutes === 10080) return ["week", "Weekly"];
  if (!minutes) return fallback;
  return minutes < 1440 ? [`${Math.round(minutes / 60)}h`, `${Math.round(minutes / 60)}-hour`] : [`${Math.round(minutes / 1440)}d`, `${Math.round(minutes / 1440)}-day`];
}
export const machineLabel = (m) => (m ? m : "this PC");
const money = (n, cur) => (cur === "USD" ? `$${n.toFixed(2)}` : cur === "CNY" ? `¥${n.toFixed(2)}` : `${n.toFixed(2)} ${cur}`);

// Demo mode (demo.js): sample limits and a sample balance instead of this computer's
function demoReadings() {
  const now = Date.now(), at = now, iso = (min) => new Date(now + min * 60000).toISOString();
  return {
    machines: { "": {
      hasClaude: true, codexPresent: true, at,
      claude: { five_hour: { used: 38, resets_at: iso(134) }, seven_day: { used: 61, resets_at: iso(3 * 1440 + 200) }, at },
      codex: { primary: { used: 22, minutes: 300, resets_at: iso(251) }, secondary: { used: 47, minutes: 10080, resets_at: iso(5 * 1440) }, at },
    } },
    deepseek: { connected: true, balance: 7.42, currency: "USD", available: true, at },
    at,
  };
}

// The rows, in a fixed order. Each: { id, name, icon, found, windows: [{ short, long, w }] | money, at, machine, hidden }
export function usageRows({ all = false } = {}) {
  const r = shared(READINGS);
  const per = r?.machines ?? {};
  const hidden = usagePrefs().hidden ?? {};
  const now = Date.now();
  const newest = (key) => {
    let best = null, where = null;
    for (const [m, x] of Object.entries(per)) if (x?.[key] && (!best || (x[key].at ?? 0) > (best.at ?? 0))) { best = x[key]; where = m; }
    return [best, where];
  };
  const where = (test) => Object.entries(per).filter(([, x]) => x && test(x)).map(([m]) => m);
  const rows = [];

  const [cl, clAt] = newest("claude");
  rows.push({
    id: "claude", name: "Claude", icon: "icons/claude.svg",
    // before the first reading arrives, show Claude (the strip's original job) rather than nothing
    found: !r || Boolean(cl) || where((x) => x.hasClaude).length > 0,
    windows: [
      { short: tr("5h"), long: tr("5-hour"), w: windowLeft(cl?.five_hour, now) },
      { short: tr("week"), long: tr("Weekly"), w: windowLeft(cl?.seven_day, now) },
    ],
    reading: Boolean(cl), at: cl?.at ?? null, machine: clAt, on: where((x) => x.hasClaude || x.claude),
  });

  const [cx, cxAt] = newest("codex");
  const pn = windowNames(cx?.primary?.minutes, ["5h", "5-hour"]), sn = windowNames(cx?.secondary?.minutes, ["week", "Weekly"]);
  rows.push({
    id: "codex", name: "Codex", icon: "icons/codex.svg",
    // a row only once Codex has logged its limits somewhere: installed-but-never-used would just be "??"
    found: Boolean(cx),
    windows: [
      { short: tr(pn[0]), long: tr(pn[1]), w: windowLeft(cx?.primary, now) },
      { short: tr(sn[0]), long: tr(sn[1]), w: windowLeft(cx?.secondary, now) },
    ],
    reading: Boolean(cx), at: cx?.at ?? null, machine: cxAt, on: where((x) => x.codexPresent),
  });

  const ds = r?.deepseek;
  const p = usagePrefs();
  const full = p.budget > 0 ? p.budget : demoOn() ? 10 : p.high > 0 ? p.high : null;
  rows.push({
    id: "deepseek", name: "DeepSeek", icon: null,
    found: Boolean(ds?.connected),
    money: ds ? {
      balance: ds.balance ?? null, currency: ds.currency ?? "USD", full, budget: p.budget > 0,
      left: ds.balance != null && full ? Math.max(0, Math.min(100, Math.round((ds.balance / full) * 100))) : null,
      text: ds.balance != null ? money(ds.balance, ds.currency ?? "USD") : "??", error: ds.error ?? null, available: ds.available !== false,
    } : null,
    reading: ds?.balance != null, at: ds?.at ?? null, machine: "",
  });

  return rows.map((x) => ({ ...x, hidden: Boolean(hidden[x.id]) })).filter((x) => all || (x.found && !x.hidden));
}

// ---- drawing ----
const SESSION_COLOR = (left) => (left > 50 ? "#5fd068" : left > 20 ? "#f2c94c" : "#e5534b");
const WEEK_COLOR = "#4fa3ff";
const MONEY_COLOR = (left) => (left == null ? "#8b95a7" : left > 25 ? "#3fb8af" : left > 10 ? "#f2c94c" : "#e5534b");

function track(t, id, left, color, low, h) {
  const framed = look().card === "framed";
  return div().flex_1().min_w(0).h(h ?? (framed ? 10 : 8)).rounded(framed ? 2 : 4).border(1).border_color(t.border).bg(framed ? "#060918" : t.background)
    .child(div().id(`${id}-fill`).h_full().rounded(framed ? 1 : 3).bg(left == null ? t.dim : color).w(`${left ?? 0}%`)
      .when(Boolean(low) && look().animate, (el) => el.loop("opacity", { from: 0.45, to: 1, period: 700 })));
}

// the original two-bar strip, for one service
function bar(t, id, label, w, color, low) {
  const left = w?.left;
  const framed = look().card === "framed";
  return h_flex().id(id).h(16).gap(6).items_center()
    .child(div().w(label.length > 3 ? 62 : 22).flex_none().text_size(12).text_color(framed ? t.input : t.muted).child(label))
    .child(track(t, id, left, color, low))
    .child(div().w(34).flex_none().text_size(12).text_color(left == null ? t.dim : t.foreground).child(left == null ? "??" : `${left}%`))
    .child(div().w(62).flex_none().truncate().text_size(12).text_color(t.dim)
      .child(w?.reset ? tr("reset") : w?.resets ? `↻ ${until(w.resets, Date.now())}` : ""));
}

const nameCell = (t, row) => h_flex().w(62).flex_none().gap(4).items_center().overflow_hidden()
  .child(row.icon ? image(row.icon).size(12).flex_none()
    : div().size(12).flex_none().rounded(2).bg("#4d6bfe").flex().items_center().justify_center().text_size(8).text_color("#ffffff").child(row.name.slice(0, 1)))
  .child(div().min_w(0).truncate().text_size(11).text_color(look().card === "framed" ? t.input : t.muted).child(row.name));

// one compact row per service, when there are several
function compact(t, row) {
  const el = h_flex().id(`cd-usage-${row.id}`).h(16).gap(6).items_center().child(nameCell(t, row));
  if (row.money) {
    const m = row.money;
    return el.child(track(t, `cd-usage-${row.id}-m`, m.left, MONEY_COLOR(m.left), m.left != null && m.left <= 10, 7))
      .child(div().w(52).flex_none().truncate().text_size(11).text_color(m.balance == null ? t.dim : t.foreground).child(m.text));
  }
  return el.children(row.windows.map((x, i) => h_flex().id(`cd-usage-${row.id}-${i}`).flex_1().min_w(0).gap(3).items_center()
    .child(div().flex_none().text_size(10).text_color(t.dim).child(x.short))
    .child(track(t, `cd-usage-${row.id}-${i}`, x.w?.left, i === 0 ? (x.w ? SESSION_COLOR(x.w.left) : t.dim) : WEEK_COLOR, x.w && x.w.left <= (i === 0 ? 20 : 10), 7))
    .child(div().w(32).flex_none().text_size(11).text_color(x.w ? t.foreground : t.dim).child(x.w ? `${x.w.left}%` : "??"))));
}

function tipFor(row, now) {
  const line = (x) => `${x.long}: ${x.w ? `${x.w.left}% left${x.w.resets ? `, resets ${clock(x.w.resets)} (in ${until(x.w.resets, now)})` : x.w.reset ? ", reset since the last reading" : ""}` : "no reading"}`;
  if (row.money) {
    const m = row.money;
    return [`${row.name}: ${m.balance == null ? "no reading" : `${m.text} left`}${m.full ? ` of ${m.budget ? "your budget" : "your last top-up"} (${money(m.full, m.currency)})` : ""}`,
      m.error ? `Last try: ${m.error}.` : "", m.available ? "" : "DeepSeek says the balance can't pay for calls right now."].filter(Boolean).join("\n");
  }
  if (!row.reading) {
    return row.id === "claude"
      ? `${row.name}: no reading yet. Claude Code reports its limits through its status line: click for setup (works for SSH machines too).`
      : `${row.name}: found on ${row.on.map(machineLabel).join(", ")}, no reading yet. Codex logs its limits once a session has sent a message.`;
  }
  return [`${row.name}`, ...row.windows.map(line), `Last reported ${ago(row.at) === "now" ? "just now" : `${ago(row.at)} ago`}, on ${machineLabel(row.machine)}.`].join("\n");
}

export function openUsageSetup() {
  openOverlay({ mod: "crewdesk", kind: "dialog", width: 520, height: 500, props: { part: "usage-setup" } });
}

// The strip's block, so it can fit its rows: [node, parent]
function findBlock(node, parent = null) {
  if (!node) return null;
  if (node.type === "block" && node.content?.mod === "crewdesk" && node.content?.props?.part === "usage") return [node, parent];
  for (const c of node.children ?? []) { const f = findBlock(c, node); if (f) return f; }
  return null;
}
function fit(view, n) {
  const want = n <= 2 ? 62 : 27 + n * 16 + (n - 1) * 3;
  if (view.fitted === want || checking()) return;
  view.fitted = want;
  const f = findBlock(layout());
  if (f && f[1]?.type === "column" && f[0].id && f[0].size?.px != null && f[0].size.px !== want) run("layout.resize", { id: f[0].id, px: want });
}

export function usageBars(view, t) {
  const now = Date.now();
  const rows = usageRows();
  fit(view, rows.length);
  let body;
  if (rows.length === 0) {
    body = v_flex().h(35).justify_center().child(div().text_size(12).text_color(t.dim).child("No AI usage found yet. Click to set up."));
  } else if (rows.length === 1 && rows[0].windows) {
    const [s, w] = rows[0].windows;
    body = v_flex().gap(3)
      .child(bar(t, "cd-usage-5h", s.long, s.w, s.w ? SESSION_COLOR(s.w.left) : t.dim, s.w && s.w.left <= 20))
      .child(bar(t, "cd-usage-7d", w.long, w.w, WEEK_COLOR, w.w && w.w.left <= 10));
  } else body = v_flex().gap(3).children(rows.map((r) => compact(t, r)));
  const tip = rows.length ? `${rows.map((r) => tipFor(r, now)).join("\n\n")}\n\nClick: usage settings.` : "Click: usage settings.";
  return div().id("cd-usage").cursor_pointer().tooltip(tip).on_mouse_down("left", stop).on_click(() => openUsageSetup())
    .child(frame(t, "cd-usage-f", body, { pad: 6 }));
}
