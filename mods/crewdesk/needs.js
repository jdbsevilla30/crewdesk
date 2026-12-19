// Needs you (part "needs"): every agent and sub-agent that needs you, plus alert settings.
// When someone new starts needing you (watchNeeds, run by the engine copy only, so it acts once):
//   · this panel is brought on screen wherever the layout keeps it (stacks select it, hidden nodes show), unless it
//     already is; any layout works, nothing is looked up by name
//   · Discord, if connected: one webhook message per new wait (name, space › tab, kind; the reason only if allowed)
// The ping sound is Herdr's own attention sound (settings.json "sounds"); this panel picks which file it plays.
// Discord webhook: tools/discord-connect.ps1 asks for it in its own tab (hidden input) and saves it DPAPI-encrypted to
// %LOCALAPPDATA%\Crewdesk\discord.key; here it is decrypted only to post, and only to discord.com.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { run, exec, shared, setShared, layout, appHome, home, readTextFile, writeTextFile, playSound, settings, checking } from "herdr";
import { crew, ago, STATE } from "./model.js";
import { frame, crest, pip, iconButton, stop, machineTag } from "./ui.js";
import { tr, word } from "./theme.js";
import { openCommand, reasonText } from "./command.js";
import { readSecret, hasSecret, connectSecret, forgetSecret, ensureDataDir } from "./secrets.js";

const CFG = "crewdesk.alerts";               // { auto, reason, ping, mentions: [token], known: [token] }
export const needsConfig = () => ({ auto: true, reason: false, ping: true, mentions: ["@everyone"], known: [], ...(shared(CFG) ?? {}) });

// mentions are kept as Discord tokens ("@everyone", "<@&ROLE_ID>", "<@USER_ID>"): `mentions` are pinged now, `known`
// remembers every one ever added, so one removed with × can be put back with a click (older saves held a string)
const listOf = (v) => (Array.isArray(v) ? v : mentionsOf(v).tokens);
const active = () => listOf(needsConfig().mentions);
const known = () => [...new Set([...listOf(needsConfig().known ?? []), ...active()])];
const setActive = (list) => save({ mentions: [...new Set(list)], known: [...new Set([...known(), ...list])] });
const forget = (tok) => save({ mentions: active().filter((x) => x !== tok), known: known().filter((x) => x !== tok) });
const idOf = (tok) => tok.replace(/[^A-Za-z0-9]/g, "_");
const chipLabel = (tok) => (tok.startsWith("<@&") ? `@role …${tok.slice(-7, -1)}` : tok.startsWith("<@") ? `@person …${tok.slice(-7, -1)}` : tok);

// Who an alert pings, from the person's list (Discord's own syntax, separated by spaces or commas):
//   @everyone · @here · <@USER_ID> (a person) · <@&ROLE_ID> (a role). Anything else is ignored (and shown as ignored).
// Returns the text to put first in the message and the allowed_mentions that lets exactly those ping.
// Forgiving: also takes role:ID / &ID / @&ID, user:ID / @ID, everyone / here. A bare ID (what Discord's Copy ID gives)
// can't be told apart, so it comes back in `bare` for the panel to ask "Role or Person?". A name (@Developers) can't be
// pinged by a webhook: it comes back in `names`.
export function mentionsOf(text) {
  const parts = String(text ?? "").split(/[\s,]+/).filter(Boolean);
  const parse = new Set(), users = new Set(), roles = new Set(), out = [], bare = [], names = [];
  for (const tok of parts) {
    let m;
    if (/^@?(everyone|here)$/i.test(tok)) { const w = `@${tok.replace(/^@/, "").toLowerCase()}`; parse.add("everyone"); out.push(w); }
    else if ((m = tok.match(/^(?:<@&(\d{15,21})>|@?&(\d{15,21})|role:(\d{15,21}))$/i))) { const id = m[1] ?? m[2] ?? m[3]; roles.add(id); out.push(`<@&${id}>`); }
    else if ((m = tok.match(/^(?:<@!?(\d{15,21})>|@(\d{15,21})|user:(\d{15,21}))$/i))) { const id = m[1] ?? m[2] ?? m[3]; users.add(id); out.push(`<@${id}>`); }
    else if (/^\d{15,21}$/.test(tok)) bare.push(tok);
    else names.push(tok);
  }
  const tokens = [...new Set(out)];
  return { tokens, prefix: tokens.join(" "), allowed: { parse: [...parse], users: [...users], roles: [...roles] }, bare, names };
}
const save = (patch) => setShared(CFG, { ...needsConfig(), ...patch });
const DOCS = "https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks";

// everyone who needs you: { h, top } (top: the agent, or the sub-agent's parent)
export function waiting() {
  return crew().flatMap((h) => [h, ...h.kids].filter((x) => x.state === "blocked").map((x) => ({ h: x, top: h })));
}

// Where this layout keeps the Needs-you panel: the path from the root to the block showing { mod: "crewdesk",
// props: { part: "needs" } }, whatever the theme calls its nodes. null if the layout has none.
function pathToNeeds(n, trail = []) {
  if (!n) return null;
  const here = [...trail, n];
  if (n.content?.mod === "crewdesk" && n.content?.props?.part === "needs") return here;
  for (const c of n.children ?? []) { const f = pathToNeeds(c, here); if (f) return f; }
  return null;
}
// is it on screen now: nothing on the path hidden, and every stack on the path showing the next node down
const showing = (path) => path.every((n, k) => !n.hidden && (n.type !== "stack" || n.active === path[k + 1]?.id));
// bring it on screen: select it in every stack on the way, and show every hidden node on the way
function reveal(path) {
  path.forEach((n, k) => {
    if (n.type === "stack" && path[k + 1] && n.active !== path[k + 1].id) run("layout.select", { stack: n.id, child: path[k + 1].id });
    if (n.hidden && n.id) run("layout.show", { id: n.id });
  });
}

// ---------- the watcher ----------
export function watchNeeds(view) {
  if (checking()) return;
  const now = waiting();
  const ids = new Set(now.map((w) => w.h.address));
  if (!view.seenNeeds) { view.seenNeeds = ids; return; }      // the first look: what was already waiting isn't news
  const fresh = now.filter((w) => !view.seenNeeds.has(w.h.address));
  view.seenNeeds = ids;
  if (!fresh.length) return;
  const path = pathToNeeds(layout());
  if (needsConfig().auto && path && !showing(path)) reveal(path);
  for (const w of fresh) postDiscord(w).catch(() => {});
}

// ---------- Discord ----------
// the webhook, from secrets.js (this PC only), and only if it's still a Discord webhook URL
async function readWebhook() {
  const url = (await readSecret("discord")) ?? "";
  return /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(url) ? url : null;
}

// an alert: the mentions (if pinging is on) go first so Discord pushes it to phones
async function post(content) {
  const url = await readWebhook();
  if (!url) return false;
  const cfg = needsConfig();
  const m = cfg.ping ? mentionsOf(active().join(" ")) : { prefix: "", allowed: { parse: [] } };
  const res = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: tr("Crewdesk"), content: `${m.prefix ? `${m.prefix}\n` : ""}${content}`.slice(0, 1900), allowed_mentions: m.allowed }),
  });
  return res.ok;
}

// One alert, from templates a theme can reword (theme.js `words`), so any theme's voice fits without code:
//   "alert.title"        "🔔 **{name}** ({who}) {kind}"   vars: name, who (program, or "sub-agent of X"), role
//                        (the theme's subtitle, else who), kind ("needs permission" / "has a question" / "needs you")
//   "alert.quote.permission" | "alert.quote.question" | "alert.quote.other"   an extra italic line (default: none)
// a = { name, role, program, parent, kind, where, machine, reason, test }
export function alertText(a) {
  const k = a.kind === "permission" || a.kind === "question" ? a.kind : "other";
  const place = [a.where, a.machine ? `on ${a.machine}` : null].filter(Boolean).join(" · ");
  const reason = a.reason ? `\n> ${String(a.reason).replace(/\s+/g, " ").slice(0, 300)}` : "";
  const who = a.parent ? tr("sub-agent of {name}", { name: a.parent }) : (a.program ?? "agent");
  const kind = tr(k === "permission" ? "needs permission" : k === "question" ? "has a question" : "needs you");
  const quote = word(`alert.quote.${k}`, "");
  const lines = [
    `${word("alert.title", "🔔 **{name}** ({who}) {kind}", { name: a.name, who, role: a.parent ? who : (a.role || who), kind })}${quote ? "" : reason}`,
    quote ? `*“${quote}”*${reason}` : null,
    place ? `📍 ${place}` : null,
  ];
  if (a.test) lines.push(`-# ${tr("Test message from Crewdesk: nobody is really waiting.")}`);
  return lines.filter(Boolean).join("\n");
}

function postDiscord({ h, top }) {
  return post(alertText({
    name: h.name, role: top.role?.name, program: top.a?.program?.name ?? top.a?.app, parent: h === top ? null : top.name,
    kind: h.ask, where: [top.a?.space_name, top.a?.tab_name].filter(Boolean).join(" › "), machine: top.machine,
    reason: needsConfig().reason ? h.skill : null,
  }));
}

// Test: a realistic alert, from a real agent when there is one
function testAlert() {
  const h = crew()[0];
  return alertText({
    name: h?.name ?? "Claude Code", role: h?.role?.name, program: h?.a?.program?.name ?? "Claude Code",
    kind: "permission", where: h ? [h.a?.space_name, h.a?.tab_name].filter(Boolean).join(" › ") : "my-space › my-tab",
    reason: needsConfig().reason ? "Bash: npm test" : null, test: true,
  });
}

export function needsInit(view, cx) {
  view.discord = undefined;
  // the add box: what's typed or pasted becomes labels as soon as it reads as mentions; a bare ID or a name stays
  // in the box with a question or a hint under it
  view.mentions = InputState.new({ placeholder: "Add: @everyone, @here, or paste <@&…> / an ID" });
  const take = (cx) => {
    if (view.adding) return;
    const m = mentionsOf(view.mentions.value());
    if (m.tokens.length && !m.bare.length && !m.names.length) {
      setActive([...active(), ...m.tokens]);
      view.adding = true; view.mentions.set_value(""); view.adding = false;
    }
    cx.notify();
  };
  view.mentions.on("change", (_e, cx) => take(cx));
  view.mentions.on("submit", (_e, cx) => take(cx));
  if (checking()) return;
  cx.spawn(async () => { await ensureDataDir(); });
  const look = (cx) => cx.spawn(async (cx) => {
    view.discord = await hasSecret("discord");
    await readSounds(view);         // also notices a change made in Herdr's Settings › Alerts
    cx.notify();
  });
  look(cx);
  cx.timer.every(15000, look);       // notices Connect / Disconnect finishing in their tab
}

// ---------- the panel ----------
const button = (t, id, label, tip, act, gold) => div().id(id).px(8).h(24).flex().items_center().rounded(3).cursor_pointer()
  .border(2).border_color(gold ? t.input : t.border).bg(gold ? t.selected : t.popover).text_size(12).text_color(gold ? t.foreground : t.muted)
  .hover((s) => s.bg(t.hover)).tooltip(tip).on_mouse_down("left", stop).on_click(act).child(label);

function card(t, { h, top }) {
  const where = [top.a?.space_name, top.a?.tab_name].filter(Boolean).join(" › ");
  const body = v_flex().gap(4)
    .child(h_flex().gap(8).items_center()
      .child(crest(t, h === top ? h : top, 36))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().gap(6).items_center()
          .child(div().flex_none().text_size(12).text_color(t.foreground).child(h.name))
          .when(h !== top, (el) => el.child(div().flex_none().text_size(12).text_color(t.dim).child(tr("sub-agent of {name}", { name: top.name }))))
          .child(div().flex_1())
          .when(Boolean(top.machine), (el) => el.child(machineTag(t, top.machine))))
        .child(h_flex().gap(6).items_center()
          .child(pip(t, "blocked", `nd-p-${h.address}`))
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(where))
          .child(div().flex_none().text_size(12).text_color(t.dim).child(h.since != null ? ago(h.since) : "")))))
    .child(div().text_size(12).text_color(t.muted).child(reasonText(h)));
  return div().id(`need-${h.address}`).cursor_pointer()
    .tooltip("Click: the command window (Ctrl+Shift+A)")
    .on_mouse_down("left", stop).on_click(() => openCommand(h.address))
    .child(frame(t, `nf-${h.address}`, body, { hot: true, pad: 7 }));
}

// ---------- sounds ----------
// Crewdesk's chiptunes (mods/crewdesk/sounds, original) or Herdr's own. Herdr plays them; the choice is
// written to settings.json "sounds" (blocked / done), which applies everywhere at once.
const SFX = "mods/crewdesk/sounds";
// the same files, named without game words in the Classic layout
// names a theme can reword (theme.js words)
const SOUNDS = {
  blocked: [["Chime", `${SFX}/chime.mp3`], ["Alert", `${SFX}/alarm.mp3`], ["Herdr's", null]],
  done: [["Success", `${SFX}/fanfare.mp3`], ["Rising", `${SFX}/levelup.mp3`], ["Herdr's", null]],
};
const SETTINGS = () => `${appHome()}/settings.json`;

async function readSounds(view) {
  const raw = await readTextFile(SETTINGS()).catch(() => null);
  try { view.sounds = (raw ? JSON.parse(raw) : {}).sounds ?? {}; } catch { view.sounds = {}; }
}
// patch: { enabled?, blocked?, done? } (null: back to Herdr's own)
async function setSounds(view, patch) {
  const raw = await readTextFile(SETTINGS());
  const obj = raw ? JSON.parse(raw) : {};
  const s = { ...(obj.sounds ?? {}) };
  for (const [k, v] of Object.entries(patch)) { if (v === null) delete s[k]; else s[k] = v; }
  obj.sounds = s;
  await writeTextFile(SETTINGS(), `${JSON.stringify(obj, null, 2)}\n`, raw);
  view.sounds = s;
}

// ---------- your own sound ----------
// Upload…: Windows' Open dialog (Herdr has no file picker for mods), or drop an MP3 on the row. The file is copied to
// ~/.config/herdr-app/sounds/ (so moving or deleting the original doesn't break it) and the copy is used.
// Remembered per kind in shared "crewdesk.alerts".custom, so switching to Chime and back keeps it one click away.
const MAX_SOUND = 5 * 1024 * 1024;
const psq = (s) => `'${String(s).replace(/'/g, "''")}'`;     // a PowerShell single-quoted string: no expansion
const customOf = (kind) => needsConfig().custom?.[kind] ?? null;

async function pickMp3() {
  const ps = "Add-Type -AssemblyName System.Windows.Forms; $o = New-Object Windows.Forms.Form -Property @{ TopMost = $true }; " +
    "$d = New-Object Windows.Forms.OpenFileDialog -Property @{ Filter = 'MP3 audio (*.mp3)|*.mp3'; Title = 'Choose a sound (MP3)' }; " +
    "if ($d.ShowDialog($o) -eq 'OK') { $d.FileName }; $o.Dispose()";
  const r = await exec("powershell", ["-NoProfile", "-STA", "-NonInteractive", "-Command", ps], { timeout: 600000 });
  return r.code === 0 ? (r.stdout.trim() || null) : null;
}

async function useOwnFile(view, kind, src) {
  view.soundError = { ...(view.soundError ?? {}), [kind]: null };
  if (!src) return;
  if (!/\.mp3$/i.test(src)) { view.soundError[kind] = "Only MP3 files work: Herdr plays MP3."; return; }
  const name = src.split(/[\\/]/).pop().replace(/[^\w.\- ]+/g, "_").slice(-60);
  const rel = `sounds/${kind}-${name}`;
  const dest = `${appHome()}\\sounds\\${kind}-${name}`;
  const ps = `$s = Get-Item -LiteralPath ${psq(src)}; if ($s.Length -gt ${MAX_SOUND}) { 'too big'; exit 2 }; ` +
    `New-Item -ItemType Directory -Force -Path ${psq(`${appHome()}\\sounds`)} | Out-Null; ` +
    `Copy-Item -LiteralPath ${psq(src)} -Destination ${psq(dest)} -Force`;
  const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], { timeout: 30000 }).catch(() => null);
  if (!r || r.code !== 0) {
    view.soundError[kind] = r?.code === 2 ? "That file is over 5 MB: pick a short sound." : "Couldn't copy that file.";
    return;
  }
  save({ custom: { ...(needsConfig().custom ?? {}), [kind]: rel } });
  await setSounds(view, { [kind]: rel });
  playSound(rel);
}

function soundRow(view, t, kind, label) {
  const current = view.sounds?.[kind] ?? null;
  // a file set before (by hand, or an upload) shows as "Yours" next to the built-in ones
  const mine = customOf(kind) ?? (current && !SOUNDS[kind].some(([, f]) => f === current) ? current : null);
  const opts = mine ? [...SOUNDS[kind], [`Yours: ${mine.split(/[\\/]/).pop().replace(new RegExp(`^${kind}-`), "")}`, mine]] : SOUNDS[kind];
  const upload = (_e, cx) => cx.spawn(async (cx) => {
    view.picking = kind; cx.notify();
    const file = await pickMp3().catch(() => null);
    view.picking = null;
    await useOwnFile(view, kind, file);
    cx.notify();
  });
  return v_flex().id(`nd-drop-${kind}`).gap(3).pl(18)
    // drop an MP3 anywhere on the row
    .on_drop((e, cx) => cx.spawn(async (cx) => { await useOwnFile(view, kind, e.paths?.[0]); cx.notify(); }))
    .child(div().text_size(12).text_color(t.muted).child(label))
    .child(h_flex().flex_wrap().gap(4).items_center()
      .children(opts.map(([name, file]) => {
        const on = file === current;
        return h_flex().id(`nd-s-${kind}-${name.replace(/\W/g, "")}`).h(22).pl(6).pr(2).gap(4).flex_none().items_center().rounded(3)
          .border(1).border_color(on ? t.input : t.border).bg(on ? t.selected : t.popover)
          .child(div().id(`nd-sp-${kind}-${name.replace(/\W/g, "")}`).text_size(12).text_color(on ? t.foreground : t.muted).cursor_pointer()
            .hover((s) => s.text_color(t.foreground)).tooltip(on ? "In use" : "Use this sound")
            .on_mouse_down("left", stop)
            .on_click((_e, cx) => cx.spawn(async (cx) => { await setSounds(view, { [kind]: file }); playSound(file ?? kind); cx.notify(); }))
            .child(tr(name)))
          .child(div().id(`nd-pl-${kind}-${name.replace(/\W/g, "")}`).size(16).flex().items_center().justify_center().rounded(2).cursor_pointer()
            .text_size(10).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Play")
            .on_mouse_down("left", stop).on_click(() => playSound(file ?? kind)).child("▶"));
      }))
      .child(div().id(`nd-up-${kind}`).h(22).px(6).flex_none().flex().items_center().rounded(3).cursor_pointer()
        .border(1).border_color(t.input).bg(t.popover).text_size(12).text_color(t.foreground).hover((s) => s.bg(t.hover))
        .tooltip("Choose an MP3 from your computer (or drop one on this row). It's copied into Herdr's folder.")
        .on_mouse_down("left", stop).on_click(upload)
        .child(view.picking === kind ? "Choosing…" : "⇪ Upload…")))
    .when(Boolean(view.soundError?.[kind]), (el) => el.child(div().text_size(12).text_color(t.blocked).child(view.soundError[kind])));
}

export function needsPanel(view, t) {
  const cfg = needsConfig();
  const list = waiting();
  const soundOn = (view.sounds ?? settings()?.sounds ?? {}).enabled !== false;

  const header = h_flex().h(36).px(10).gap(6).flex_none().items_center()
    .child(div().flex_none().text_size(12).text_color(t.input).child(tr("NEEDS YOU")))
    .child(div().flex_1().text_size(12).text_color(t.dim).child(String(list.length)))
    .child(iconButton(t, "nd-close", "mods/pane/close.svg", "Close", () => run("layout.hide", { id: "panel" })));

  const cards = list.length
    ? list.map((w) => card(t, w))
    : [div().px(4).py(8).text_size(12).text_color(t.dim).child(tr("Nobody needs you right now."))];

  const toggle = (id, on, label, tip, act) => h_flex().id(id).gap(6).items_center().cursor_pointer().tooltip(tip)
    .on_mouse_down("left", stop).on_click(act)
    .child(div().text_size(12).text_color(on ? t.input : t.dim).child(on ? "☑" : "☐"))
    .child(div().text_size(12).text_color(t.muted).child(label));

  const alerts = frame(t, "nd-alerts", v_flex().gap(6)
    .child(div().text_size(12).text_color(t.foreground).child("When someone new needs you"))
    .child(toggle("nd-auto", cfg.auto, "Switch to this tab", "Show this tab (and open the panel) when a new wait starts; nothing happens if it's already showing",
      () => save({ auto: !cfg.auto })))
    // sounds: Herdr plays them (settings.json "sounds"); this picks the files
    .child(toggle("nd-sound-on", soundOn, "Play sounds", "Herdr's alert sounds, for every layout (settings.json › sounds.enabled)",
      (_e, cx) => cx.spawn(async (cx) => { await setSounds(view, { enabled: !soundOn }); cx.notify(); })))
    .when(soundOn, (el) => el
      .child(soundRow(view, t, "blocked", tr("When an agent needs you")))
      .child(soundRow(view, t, "done", tr("When an agent finishes"))))
    .child(h_flex().gap(6).items_center()
      .child(div().text_size(12).text_color(view.discord ? t.input : t.dim).child(view.discord ? "◆" : "◇"))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(view.discord === undefined ? "Discord: checking…"
        : view.discord ? "Discord: on" : "Discord: not connected"))
      .when(view.discord === false, (el) => el.child(button(t, "nd-connect", "Connect", "Opens a tab with the steps; paste your Discord webhook link there (it stays hidden and is saved encrypted)",
        () => connectSecret("discord"), true)))
      .when(Boolean(view.discord), (el) => el
        .child(button(t, "nd-test", "Test", tr("Send a sample alert"), (_e, cx) => cx.spawn(async (cx) => {
          view.testResult = (await post(testAlert()).catch(() => false)) ? "Sent: check your Discord." : "Couldn't send.";
          cx.notify();
        })))
        // two steps: the first click asks, the second deletes
        .child(button(t, "nd-forget", view.confirmForget ? "Yes, delete" : "Disconnect",
          view.confirmForget ? "Deletes the saved webhook from this PC; alerts stop until you connect again" : "Delete the saved webhook from this PC (asks first)",
          (_e, cx) => {
            if (!view.confirmForget) { view.confirmForget = true; cx.notify(); return; }
            cx.spawn(async (cx) => { await forgetSecret("discord"); view.confirmForget = false; view.discord = false; cx.notify(); });
          }, view.confirmForget))
        .when(Boolean(view.confirmForget), (el2) => el2.child(button(t, "nd-forget-no", "Keep", "Don't delete the webhook",
          (_e, cx) => { view.confirmForget = false; cx.notify(); })))))
    // what Discord alerts are (always), and how to get a webhook (until one is connected)
    .child(div().pl(18).text_size(12).text_color(t.dim).child(tr("Get a Discord message when an agent needs you, so you can step in from anywhere.")))
    .when(view.discord === false, (el) => el.child(v_flex().gap(2).pl(18)
      .child(div().text_size(12).text_color(t.dim).child("In Discord: Server Settings › Integrations › Webhooks › New Webhook › pick a name and channel › Copy Webhook URL. Then click Connect and paste it."))
      .child(div().id("nd-help").text_size(12).text_color(t.input).cursor_pointer().hover((s) => s.text_color(t.foreground))
        .tooltip(DOCS).on_mouse_down("left", stop).on_click(() => exec("explorer", [DOCS]).catch(() => {}))
        .child("Discord's guide to webhooks ↗"))))
    .when(Boolean(view.discord), (el) => el.child(toggle("nd-reason", cfg.reason, "Include the reason (what the agent asked)",
      "Off: Discord gets only the name, space, tab and kind. On: also the agent's question or the command it wants to run",
      () => save({ reason: !cfg.reason }))))
    // mentions: what makes Discord push the alert to a phone
    .when(Boolean(view.discord), (el) => el
      .child(toggle("nd-ping", cfg.ping, tr("Ping (mention) on Discord"),
        "On: the alert starts with these mentions, so Discord notifies phones even in a quiet channel", () => save({ ping: !cfg.ping })))
      .when(cfg.ping, (el2) => {
        const now = active();
        const earlier = known().filter((x) => !now.includes(x));
        const pending = mentionsOf(view.mentions.value());     // what's still in the add box
        const tip = (tok) => (tok.startsWith("<@&") ? `Role ${tok.slice(3, -1)}` : tok.startsWith("<@") ? `Person ${tok.slice(2, -1)}`
          : tok === "@here" ? "Only people online now" : "Everyone in the channel");
        const chip = (tok, on) => h_flex().id(`nd-chip-${on ? "on" : "off"}-${idOf(tok)}`).h(22).pl(6).pr(2).gap(4).flex_none().items_center().rounded(3)
          .border(1).border_color(on ? t.input : t.border).bg(on ? t.selected : t.popover).tooltip(tip(tok))
          .child(div().id(`nd-chip-l-${on ? "on" : "off"}-${idOf(tok)}`).text_size(12).text_color(on ? t.foreground : t.dim)
            .when(!on, (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_mouse_down("left", stop)
              .on_click(() => setActive([...now, tok])))
            .child(on ? chipLabel(tok) : `+ ${chipLabel(tok)}`))
          .child(div().id(`nd-chip-x-${on ? "on" : "off"}-${idOf(tok)}`).size(16).flex().items_center().justify_center().rounded(2).cursor_pointer()
            .text_size(12).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
            .tooltip(on ? "Stop pinging this (kept under Earlier)" : "Forget this one")
            .on_mouse_down("left", stop).on_click(() => (on ? setActive(now.filter((x) => x !== tok)) : forget(tok)))
            .child("×"));
        const resolve = (id, form) => () => {
          setActive([...now, form]);
          view.adding = true;
          view.mentions.set_value(view.mentions.value().split(/[\s,]+/).filter((x) => x && x !== id).join(" "));
          view.adding = false;
        };
        return el2.child(v_flex().gap(4).pl(18)
          // pinged now: a label each, × to stop
          .child(h_flex().flex_wrap().gap(4).items_center()
            .children(now.map((tok) => chip(tok, true)))
            .when(!now.length, (el3) => el3.child(div().text_size(12).text_color(t.dim).child("Nobody: alerts won't ping."))))
          // removed before: click to ping again, × to forget
          .when(earlier.length > 0, (el3) => el3.child(h_flex().flex_wrap().gap(4).items_center()
            .child(div().text_size(12).text_color(t.dim).child("Earlier:"))
            .children(earlier.map((tok) => chip(tok, false)))))
          .child(h_flex().gap(4).items_center()
            .child(h_flex().flex_1().min_w(0).h(26).px(6).items_center().rounded(3).border(2).border_color(t.border).bg(t.background)
              .child(Input.new(view.mentions).flex_1().h_full().text_size(12).text_color(t.foreground)))
            .when(!now.includes("@everyone"), (el3) => el3.child(button(t, "nd-m-everyone", "+ @everyone", "Everyone in the channel", () => setActive([...now, "@everyone"]))))
            .when(!now.includes("@here"), (el3) => el3.child(button(t, "nd-m-here", "+ @here", "Only people online now", () => setActive([...now, "@here"])))))
          // a pasted ID: ask what it is
          .children(pending.bare.map((id) => h_flex().gap(4).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.blocked).child(`${id}: a role or a person?`))
            .child(button(t, `nd-r-${id}`, "Role", "Ping everyone with this role", resolve(id, `<@&${id}>`)))
            .child(button(t, `nd-u-${id}`, "Person", "Ping this one person", resolve(id, `<@${id}>`)))))
          .when(pending.names.length > 0, (el3) => el3.child(div().text_size(12).text_color(t.blocked)
            .child(`${pending.names.join(" ")}: Discord needs the code or ID, not the name. See below.`)))
          .child(v_flex().gap(2)
            .child(div().text_size(12).text_color(t.muted).child("Ping a specific role or person:"))
            .child(div().text_size(12).text_color(t.dim).child(
              "1. In any Discord channel, type a backslash before the mention and send it: \\@Developers or \\@yourname."))
            .child(div().text_size(12).text_color(t.dim).child(
              "2. Discord shows it as code, like <@&123…>. Copy that and paste it here."))
            .child(div().text_size(12).text_color(t.dim).child(
              "No luck? Turn on Developer Mode (User Settings › Advanced), right-click the role or person › Copy ID, paste it, then pick Role or Person."))));
      }))
    .when(Boolean(view.testResult), (el) => el.child(div().text_size(12).text_color(t.dim).child(view.testResult))), { pad: 8 });

  return v_flex().size_full().bg(t.chrome).child(header)
    .child(v_flex().id("nd-list").flex_1().min_h(0).gap(8).px(10).pb(10).overflow_y_scrollbar()
      .children(cards)
      .child(div().h(4))
      .child(alerts));
}
