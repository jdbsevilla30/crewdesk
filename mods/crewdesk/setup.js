// First-time setup (dialog, part "setup"): pick only the features you want, after Crewdesk looks at what you already have.
//   1. Detect (read-only): Git, Node.js, Claude Code, Codex; Claude's status line; keys.json; other mods that already show
//      Linear tickets, send Discord alerts or show usage; Herdr's worktree mod; Wayfarer; Crewdesk parts already placed.
//   2. A card per feature: what it needs, what was found, Missing / Partial / Covered / Conflict, a recommendation.
//      Nothing is ticked for you.
//   3. "Install selected" (a big push button) shows every change first; "Yes, install" makes them:
//      panels into the shown layout (layout.set; Herdr's own read-only layouts get a copy, <name>-crewdesk, instead),
//      the command window's key (only a free one, into keys.json's "global"), Claude's status line on this PC
//      (statusline-install.js: only if none is set). Skipped features install nothing and need nothing.
// Opens from: the installers (mod.open), the first Ctrl+Shift+A before anything is placed, the usage settings.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, run, shared, setShared, closeOverlay, openOverlay, props, checking, appHome, home, readTextFile, writeTextFile,
  knownAgents, layout, layouts, window as win } from "herdr";
import { frame, stop } from "./ui.js";
import { stateColor } from "./model.js";
import { tr } from "./theme.js";
import { installStatusLine } from "./usagesetup.js";

export const SETUP_KEY = "crewdesk.setup";                  // { at, picked: [...], layout }
const SHIPPED = new Set(["main", "terminals", "win98"]);   // Herdr's own layouts: read-only, so we place into a copy
const KEY_CHOICES = ["ctrl-shift-a", "ctrl-shift-y", "ctrl-shift-j", "ctrl-shift-u", "ctrl-shift-i"];
const PANEL_PARTS = ["board", "needs", "tabs", "usage"];
const isWindows = () => (win()?.platform ?? "windows") === "windows";
const keyLabel = (k) => k.split("-").map((p) => p[0].toUpperCase() + p.slice(1)).join("+");

export function openSetup() {
  openOverlay({ mod: "crewdesk", kind: "dialog", width: 640, height: 660, modal: true, props: { part: "setup" } });
}

// ---- reading the layout ----
function walk(node, fn, parent = null) {
  if (!node || typeof node !== "object") return;
  fn(node, parent);
  for (const c of node.children ?? []) walk(c, fn, node);
  for (const c of node.floating ?? []) walk(c.node ?? c, fn, node);
}
export function placedParts(tree = layout()) {
  const s = new Set();
  walk(tree, (n) => { if (n.content?.mod === "crewdesk") s.add(n.content?.props?.part ?? "next"); });
  return s;
}
function modsIn(tree) {
  const s = new Set();
  walk(tree, (n) => { if (n.content?.mod) s.add(n.content.mod); });
  return s;
}

// ---- 1. detect (read-only) ----
const SCAN_PS = (dir) => `$ErrorActionPreference='SilentlyContinue'
Get-ChildItem -Directory -LiteralPath '${dir.replace(/'/g, "''")}' | Where-Object { $_.Name -ne 'crewdesk' } | ForEach-Object {
  $t = (Get-ChildItem -LiteralPath $_.FullName -Recurse -File -Include *.js,*.json | Get-Content -Raw) -join "\`n"
  $f = @()
  if ($t -match 'api\\.linear\\.app') { $f += 'linear' }
  if ($t -match 'discord(app)?\\.com/api/webhooks') { $f += 'discord' }
  if ($t -match 'rate_limits|usage\\.json') { $f += 'usage' }
  "MOD $($_.Name) $($f -join ',')"
}`;
const SCAN_SH = `cd "$1" || exit 0
for d in */; do n="\${d%/}"; [ "$n" = crewdesk ] && continue; f=""
  grep -rqs --include='*.js' --include='*.json' 'api\\.linear\\.app' "$d" && f="$f,linear"
  grep -rqsE --include='*.js' --include='*.json' 'discord(app)?\\.com/api/webhooks' "$d" && f="$f,discord"
  grep -rqsE --include='*.js' --include='*.json' 'rate_limits|usage\\.json' "$d" && f="$f,usage"
  echo "MOD $n \${f#,}"; done`;

async function version(cmd) {
  const r = await exec(cmd, ["--version"], { timeout: 15000 }).catch(() => null);
  return r?.code === 0 ? (r.stdout.trim().match(/\d+(\.\d+)+/)?.[0] ?? "found") : null;
}

async function detect() {
  const d = { mods: {}, keyFree: null, keyTaken: null, keysOk: false };
  const [git, node, agents] = await Promise.all([version("git"), version("node"), knownAgents().catch(() => [])]);
  const has = (re) => agents.some((a) => a.installed && re.test(`${a.key ?? ""} ${a.name ?? ""}`));
  Object.assign(d, { git, node, claude: has(/claude/i), codex: has(/codex/i) });

  // Claude Code's status line
  const cs = await readTextFile(`${home()}/.claude/settings.json`).catch(() => null);
  try { const cmd = cs ? JSON.parse(cs).statusLine?.command : null; d.statusLine = cmd ? (String(cmd).includes("usage-statusline") ? "crewdesk" : String(cmd)) : null; }
  catch { d.statusLine = "unreadable"; }

  // keys.json: what Ctrl+Shift+A does now, and the first free key for the command window
  const kraw = await readTextFile(`${appHome()}/keys.json`).catch(() => null);
  if (kraw) {
    try {
      const k = JSON.parse(kraw.replace(/^\uFEFF/, ""));
      d.keysOk = true;
      const bound = (key) => Object.values(k).map((sec) => sec?.[key]).find((v) => v != null);
      d.keyMine = Object.entries(k.global ?? {}).find(([, v]) => v === "mod.open:crewdesk")?.[0] ?? null;
      const a = bound("ctrl-shift-a");
      d.keyTaken = a != null && a !== "mod.open:crewdesk" ? (typeof a === "string" ? a : a.command ?? "something") : null;
      d.keyFree = KEY_CHOICES.find((c) => bound(c) == null) ?? null;
    } catch { /* not plain JSON: leave keys alone */ }
  }

  // other mods: what they already do
  const dir = `${appHome()}${isWindows() ? "\\" : "/"}mods`;
  const r = await (isWindows()
    ? exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", SCAN_PS(dir)], { timeout: 60000 })
    : exec("sh", ["-c", SCAN_SH, "sh", dir], { timeout: 60000 })).catch(() => null);
  for (const line of (r?.stdout ?? "").split(/\r?\n/)) {
    const m = line.match(/^MOD (\S+) ?(.*)$/);
    if (m) d.mods[m[1]] = new Set(m[2].split(",").filter(Boolean));
  }
  return d;
}

// ---- 2. classify ----
const STATUS = {
  missing: { label: "Missing", color: (t) => stateColor(t, "working") },
  partial: { label: "Partial", color: (t) => stateColor(t, "blocked") },
  covered: { label: "You have this", color: (t) => stateColor(t, "done") },
  conflict: { label: "Conflict", color: (t) => stateColor(t, "error") },
  placed: { label: "Already added", color: (t) => t.muted },
};

function features(d, tree) {
  const placed = placedParts(tree);
  const inLayout = modsIn(tree);
  const withFlag = (f) => Object.entries(d.mods).filter(([, s]) => s.has(f)).map(([n]) => n);
  const where = (names) => names.map((n) => `${n}${inLayout.has(n) ? " (in this layout)" : ""}`).join(", ");
  const wayfarer = "wayfarer" in d.mods;
  const list = [];

  { // board + Accept
    const other = withFlag("linear").filter((n) => n !== "wayfarer");
    const found = [other.length ? `Linear tickets already in mods/${where(other)}` : null,
      wayfarer ? "Wayfarer (Crewdesk came from it: it has its own board)" : null,
      "worktree" in d.mods ? "Herdr's worktree mod (starts worktrees, not from tickets)" : null,
      d.git ? `Git ${d.git}` : "no Git: Accept still works, but not in new worktrees"].filter(Boolean);
    const status = placed.has("board") ? "placed" : other.length || wayfarer ? "covered" : "missing";
    list.push({ id: "board", name: "Linear board + Accept", needs: "a Linear API key (Connect, in the panel); Git for worktrees",
      found, status, rec: status === "covered" ? "Keep yours, unless you want Crewdesk's status/assignee changes and one-click Accept." : "Add it if you work from Linear." });
  }
  { // Needs you
    const other = withFlag("discord").filter((n) => n !== "wayfarer");
    const found = [other.length ? `Discord alerts already in mods/${where(other)}` : null,
      wayfarer ? "Wayfarer's party list already flags agents that need you" : null,
      "Herdr's own toast when an agent needs you"].filter(Boolean);
    const status = placed.has("needs") ? "placed" : other.length || wayfarer ? "conflict" : "partial";
    list.push({ id: "needs", name: "Needs you", needs: "nothing (a Discord webhook is optional)", found, status,
      rec: status === "conflict" ? "Pick one alerting panel: two would double the sounds and Discord posts." : "Adds a list of who is waiting, sounds and optional Discord pings on top of Herdr's toast." });
  }
  { // Usage
    const other = withFlag("usage").filter((n) => n !== "wayfarer");
    const found = [other.length ? `usage shown by mods/${where(other)}` : null,
      d.claude ? "Claude Code" : null, d.codex ? "Codex" : null, d.node ? `Node.js ${d.node}` : "no Node.js (Claude's row needs it)",
      d.statusLine === "crewdesk" ? "Crewdesk's status line is already set" : d.statusLine === "unreadable" ? "~/.claude/settings.json isn't valid JSON"
        : d.statusLine ? "Claude Code already has a status line (it will be left alone)" : null].filter(Boolean);
    const status = placed.has("usage") ? "placed" : other.length ? "covered" : !d.claude && !d.codex ? "partial" : "missing";
    list.push({ id: "usage", name: "Usage limits", needs: "Node.js for Claude's row; nothing for Codex; a key for DeepSeek", found, status,
      rec: !d.claude && !d.codex ? "No Claude Code or Codex found here: rows would stay empty until one is." : status === "covered" ? "Keep yours, or add the strip for SSH machines and Codex too." : "A small strip; also keeps alerts running when it's the only Crewdesk panel.",
      canStatusLine: d.claude && d.node && !d.statusLine });
  }
  { // Agents by tab
    const status = placed.has("tabs") ? "placed" : inLayout.has("agents") || wayfarer ? "partial" : "missing";
    list.push({ id: "tabs", name: "Agents by tab", needs: "nothing", found: [inLayout.has("agents") ? "Herdr's agents list is in this layout (a flat list)" : null,
      wayfarer ? "Wayfarer's party list" : null].filter(Boolean), status, rec: "Groups agents and sub-agents by tab, with cleanup of empty tabs." });
  }
  { // Command window key
    const status = d.keyMine ? "placed" : d.keyTaken ? "conflict" : "missing";
    list.push({ id: "key", name: "Command window key", needs: "a free key", status,
      found: [d.keyMine ? `${keyLabel(d.keyMine)} already opens it` : d.keyTaken ? `Ctrl+Shift+A already runs ${d.keyTaken}` : null,
        !d.keysOk ? "keys.json couldn't be read as plain JSON, so keys are left to you" : null].filter(Boolean),
      rec: !d.keysOk || !d.keyFree ? "Add a key by hand (see examples/keys.json)." : d.keyTaken ? `Keep yours; Crewdesk would use ${keyLabel(d.keyFree)}.` : `${keyLabel(d.keyFree)} opens the next agent that needs you.`,
      disabled: !d.keysOk || !d.keyFree });
  }
  return list;
}

// ---- 3. apply ----
function freeId(tree, want) {
  const ids = new Set();
  walk(tree, (n) => { if (n.id) ids.add(n.id); });
  let id = want, i = 2;
  while (ids.has(id)) id = `${want}-${i++}`;
  return id;
}
const block = (tree, part, extra = {}) => ({ id: freeId(tree, `crewdesk-${part}`), type: "block", ...extra, content: { mod: "crewdesk", props: { part } } });
// the block showing the tabs ({ tab: "active" }) and its parent
function findTabArea(tree) {
  let hit = null;
  walk(tree, (n, parent) => { if (!hit && n.content?.tab && parent) hit = [n, parent]; });
  return hit;
}
// a side panel stack beside the tab area (Herdr main's Files/Changes): [stack, the column holding it]
function findSideStack(row) {
  for (const c of row.children ?? []) {
    if (c.type === "stack") return [c, null];
    if (c.type === "column") { const s = (c.children ?? []).find((x) => x.type === "stack"); if (s) return [s, c]; }
  }
  return null;
}
// swap `node` in `parent` for `wrapper`, which takes over its size and holds it
function wrap(parent, node, wrapper) {
  const i = parent.children.indexOf(node);
  wrapper.size = node.size ?? { weight: 1 };
  node.size = { weight: 1 };
  parent.children[i] = wrapper;
}

// Where panels go, in the layout's own terms (INTEGRATION.md rule 7), never replacing anything:
//   1. a panel stack already beside the tab area: Crewdesk's panels join it as more children (usage on top of its column)
//   2. else, the tab area sits in a row: a Crewdesk column is added at the row's end (on the right)
//   3. else (the tab area sits in a column): the tab area is wrapped in a row with the Crewdesk column beside it
// Returns { tree, where } or null when there is no tab area to work from.
function withPanels(tree, parts) {
  const t = JSON.parse(JSON.stringify(tree));
  const hit = findTabArea(t);
  if (!hit) return null;
  const [tab, parent] = hit;
  const big = parts.filter((p) => p !== "usage");
  const usage = parts.includes("usage") ? block(t, "usage", { size: { px: 62 } }) : null;

  const side = parent.type === "row" ? findSideStack(parent) : null;
  if (side && big.length) {
    const [stack, col] = side;
    for (const p of big) stack.children.push(block(t, p));
    stack.active = stack.children[stack.children.length - big.length].id;
    if (usage && col) col.children.unshift(usage);
    else if (usage) wrap(parent, stack, { id: freeId(t, "crewdesk-panel"), type: "column", children: [usage, stack] });
    return { tree: t, where: `in the "${stack.id}" panel beside your tabs${usage && col ? `, usage on top of it` : ""}` };
  }
  if (!big.length) {             // only the usage strip: across the top of the tab area
    if (parent.type === "column") parent.children.splice(parent.children.indexOf(tab), 0, usage);
    else wrap(parent, tab, { id: freeId(t, "crewdesk-work"), type: "column", children: [usage, tab] });
    return { tree: t, where: "as a strip above your tabs" };
  }
  const children = usage ? [usage] : [];
  if (big.length === 1) children.push(block(t, big[0], { size: { weight: 1 } }));
  else {
    const kids = big.map((p) => block(t, p));
    children.push({ id: freeId(t, "crewdesk-stack"), type: "stack", header: "tabs", active: kids[0].id, size: { weight: 1 }, children: kids });
  }
  const column = { id: freeId(t, "crewdesk"), type: "column", size: { px: 380 }, children };
  if (parent.type === "row") parent.children.splice(parent.children.indexOf(tab) + 1, 0, column);
  else wrap(parent, tab, { id: freeId(t, "crewdesk-row"), type: "row", children: [tab, column] });
  return { tree: t, where: "in a new column to the right of your tabs" };
}

function plan(view) {
  const d = view.det, name = shared("layout") ?? "main";
  const parts = PANEL_PARTS.filter((p) => view.pick.has(p));
  const shippedLayout = SHIPPED.has(name);
  let copy = null;
  if (parts.length && shippedLayout) {
    const taken = new Set(layouts());
    copy = `${name}-crewdesk`;
    for (let i = 2; taken.has(copy); i++) copy = `${name}-crewdesk-${i}`;
  }
  const steps = [];
  const placed = parts.length ? withPanels(layout(), parts) : null;
  if (parts.length) {
    const names = parts.map((p) => view.features.find((f) => f.id === p)?.name ?? p).join(", ");
    if (!placed) steps.push(`Panels (${names}): this layout has no tab area to put them beside, so they are skipped. Ask your AI agent to place them (INTEGRATION.md).`);
    else steps.push(copy ? `Herdr's "${name}" layout is read-only, so make your own copy "${copy}" with ${names} ${placed.where}. Your "${name}" stays as it is; you can switch at the end.`
      : `Add ${names} to your "${name}" layout, ${placed.where}. Nothing already there is removed.`);
  }
  if (view.pick.has("key")) steps.push(`Bind ${keyLabel(d.keyFree)} in keys.json (global) to the command window. Herdr then stops updating keys.json's defaults for you (any edit does).`);
  if (view.pick.has("statusline")) steps.push("Set Claude Code's status line on this PC (~/.claude/settings.json; the old file is kept as settings.json.before-crewdesk).");
  return { parts, copy, name, steps, placed };
}

async function apply(view) {
  const p = plan(view), d = view.det, log = [];
  const say = (ok, text) => log.push({ ok, text });
  if (p.parts.length) {
    try {
      if (!p.placed) throw new Error("this layout has no tab area to put them beside; ask your AI agent to place them (INTEGRATION.md)");
      const tree = p.placed.tree;
      if (p.copy) {
        await writeTextFile(`${appHome()}/layouts/${p.copy}.json`, `${JSON.stringify(tree, null, 2)}\n`, null);
        say(true, `Made "${p.copy}" with the panels.`);
        view.switchTo = p.copy;
      } else {
        run("layout.set", { layout: tree });
        say(true, `Added the panels to "${p.name}".`);
      }
    } catch (e) { say(false, `Panels: ${String(e?.message ?? e)}`); }
  }
  if (view.pick.has("key")) {
    const file = `${appHome()}/keys.json`;
    try {
      const raw = await readTextFile(file);
      const bom = raw.startsWith("\uFEFF") ? "\uFEFF" : "";
      const k = JSON.parse(raw.slice(bom.length));
      k.global = { ...(k.global ?? {}), [d.keyFree]: "mod.open:crewdesk" };
      const nl = raw.includes("\r\n") ? "\r\n" : "\n";
      await writeTextFile(file, `${bom}${JSON.stringify(k, null, 2).replace(/\n/g, nl)}${nl}`, raw);
      say(true, `${keyLabel(d.keyFree)} now opens the command window.`);
    } catch (e) { say(false, `Key: ${String(e?.message ?? e)}`); }
  }
  if (view.pick.has("statusline")) {
    view.setup = view.setup ?? {};
    await installStatusLine(view, "");
    const msg = view.setup[""]?.msg ?? "";
    say(msg.startsWith("Done"), `Claude's status line: ${msg}`);
  }
  setShared(SETUP_KEY, { at: Date.now(), picked: [...view.pick], layout: p.copy ?? p.name });
  view.log = log;
}

// ---- the dialog ----
// A push button: a thick darker bottom edge that it sinks into when pressed.
function pushButton(t, id, label, act, { primary = true, disabled = false } = {}) {
  const face = disabled ? t.surface : primary ? t.accent : t.raised;
  return div().id(id).flex_none().pt(2)
    .child(div().id(`${id}~face`).px(22).h(38).flex().items_center().justify_center().rounded(8)
      .bg(face).border(2).border_color("#00000055").border_b(6)
      .text_size(14).text_color(disabled ? t.dim : primary ? "#ffffff" : t.foreground)
      .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.92))
        .active((s) => s.border_b(2).mt(4))
        .on_mouse_down("left", stop).on_click(act))
      .child(label));
}

function tickBox(t, on, disabled) {
  return div().size(18).flex_none().rounded(4).border(2).border_color(disabled ? t.border : on ? t.accent : t.muted)
    .bg(on ? t.accent : "#00000000").flex().items_center().justify_center().text_size(12).text_color("#ffffff").child(on ? "✓" : "");
}

function featureCard(t, view, f) {
  const st = STATUS[f.status];
  const locked = f.status === "placed" || f.disabled;
  const on = view.pick.has(f.id);
  const toggle = (id) => (_e, cx) => {
    if (view.pick.has(id)) { view.pick.delete(id); if (id === "usage") view.pick.delete("statusline"); } else view.pick.add(id);
    cx.notify();
  };
  const body = v_flex().gap(3)
    .child(h_flex().gap(8).items_center()
      .child(tickBox(t, on || f.status === "placed", locked))
      .child(div().flex_1().text_size(14).text_color(locked ? t.muted : t.foreground).child(f.name))
      .child(div().flex_none().px(6).rounded(3).border(1).border_color(st.color(t)).text_size(11).text_color(st.color(t)).child(st.label)))
    .child(div().pl(26).text_size(12).text_color(t.muted).child(`Needs: ${f.needs}`))
    .when(f.found.length > 0, (el) => el.child(div().pl(26).text_size(12).text_color(t.muted).child(`Found: ${f.found.join(" · ")}`)))
    .when(f.status !== "placed", (el) => el.child(div().pl(26).text_size(12).text_color(t.dim).child(f.rec)));
  if (f.canStatusLine && on) {
    const so = view.pick.has("statusline");
    body.child(h_flex().id("su-sl").pl(26).pt(4).gap(8).items_center().cursor_pointer().on_mouse_down("left", stop).on_click(toggle("statusline"))
      .child(tickBox(t, so, false))
      .child(div().text_size(12).text_color(t.foreground).child("Also set up Claude's status line on this PC (Claude reports its limits only through it)")));
  }
  const card = frame(t, `su-f-${f.id}`, body, { hot: on, pad: 8 });
  return locked ? card : div().id(`su-c-${f.id}`).cursor_pointer().on_mouse_down("left", stop).on_click(toggle(f.id)).child(card);
}

export function featuresInit(view, cx) {
  view.pick = new Set();
  view.step = "detect";
  if (checking()) return;
  cx.spawn(async (cx) => {
    try { view.det = await detect(); } catch (e) { view.det = { mods: {}, error: String(e?.message ?? e) }; }
    view.features = features(view.det, layout());
    view.step = "pick";
    cx.notify();
  });
}

export function featuresWindow(view, t) {
  const close = () => closeOverlay(props().overlay);
  const head = h_flex().items_center().gap(8)
    .child(div().flex_1().text_size(16).text_color(t.foreground).child(tr("Set up Crewdesk")))
    .child(div().id("su-close").px(8).h(24).flex().items_center().rounded(3).cursor_pointer().border(1).border_color(t.border)
      .text_size(12).text_color(t.muted).hover((s) => s.bg(t.hover)).on_mouse_down("left", stop).on_click(close).child("Close"));
  const root = v_flex().id("su-root").size_full().bg(t.popover).p(14).gap(10).child(head);

  if (view.step === "detect") {
    return root.child(div().text_size(13).text_color(t.muted).child("Looking at what you already have (Git, Node.js, Claude Code, Codex, your keys, your other mods)… nothing is changed."));
  }

  if (view.step === "pick") {
    const n = [...view.pick].filter((x) => x !== "statusline").length;
    return root
      .child(div().text_size(12).text_color(t.muted).child("Pick only what you want. Nothing is ticked for you, and nothing you already have is replaced. You can come back any time (usage settings › Choose features)."))
      .when(Boolean(view.det?.error), (el) => el.child(div().text_size(12).text_color(stateColor(t, "error")).child(`Some checks didn't finish: ${view.det.error}`)))
      .child(v_flex().id("su-scroll").flex_1().min_h(0).gap(8).overflow_y_scrollbar().children(view.features.map((f) => featureCard(t, view, f))))
      .child(h_flex().gap(12).items_center().justify_end()
        .child(div().flex_1().text_size(12).text_color(t.dim).child(n ? `${n} selected. You'll see every change before anything happens.` : "Tick a feature to install it."))
        .child(pushButton(t, "su-go", n ? `Install selected (${n})` : "Install selected", (_e, cx) => { view.step = "confirm"; cx.notify(); }, { disabled: !n })));
  }

  if (view.step === "confirm") {
    const p = plan(view);
    return root
      .child(div().text_size(14).text_color(t.foreground).child("Crewdesk will make these changes. OK?"))
      .child(v_flex().id("su-plan").flex_1().min_h(0).gap(6).overflow_y_scrollbar()
        .children(p.steps.map((s, i) => frame(t, `su-s-${i}`, div().text_size(13).text_color(t.foreground).child(`${i + 1}. ${s}`), { pad: 8 })))
        .child(div().text_size(12).text_color(t.dim).child("Nothing else is touched. Linear, Discord and DeepSeek keys are connected later, from the panels.")))
      .child(h_flex().gap(12).items_center().justify_end()
        .child(pushButton(t, "su-back", "Back", (_e, cx) => { view.step = "pick"; cx.notify(); }, { primary: false }))
        .child(pushButton(t, "su-yes", "Yes, install", (_e, cx) => {
          view.step = "busy"; cx.notify();
          cx.spawn(async (cx) => { await apply(view); view.step = "done"; cx.notify(); });
        })));
  }

  if (view.step === "busy") return root.child(div().text_size(13).text_color(t.muted).child("Installing…"));

  // done
  const placed = placedParts();
  return root
    .child(div().text_size(14).text_color(t.foreground).child("Done."))
    .child(v_flex().id("su-log").flex_1().min_h(0).gap(6).overflow_y_scrollbar()
      .children((view.log ?? []).map((l, i) => div().id(`su-l-${i}`).text_size(13).text_color(l.ok ? t.foreground : stateColor(t, "error")).child(`${l.ok ? "✓" : "✕"} ${l.text}`)))
      .when(!view.switchTo && view.pick.has("board") && !placed.has("board"), (el) => el.child(div().text_size(12).text_color(stateColor(t, "error"))
        .child("The board isn't in the layout yet: Herdr may have refused the change. See `herdr-app status` for why.")))
      .when(view.pick.has("board"), (el) => el.child(div().text_size(12).text_color(t.muted).child("Next: Connect Linear from the board (or Try with sample tickets).")))
      .when(view.pick.has("needs"), (el) => el.child(div().text_size(12).text_color(t.muted).child("Optional: connect Discord from the Needs you panel."))))
    .child(h_flex().gap(12).items_center().justify_end()
      .when(Boolean(view.switchTo), (el) => el.child(pushButton(t, "su-switch", `Switch to "${view.switchTo}"`, () => { const n = view.switchTo; close(); run("layout.switch", { name: n }); })))
      .child(pushButton(t, "su-done", "Close", close, { primary: !view.switchTo })));
}

// The first Ctrl+Shift+A (mod.open:crewdesk) with nothing set up and nobody waiting opens setup instead.
export const needsFirstSetup = () => !shared(SETUP_KEY) && placedParts().size === 0;
export const markSetupSeen = () => setShared(SETUP_KEY, { at: Date.now(), picked: [], layout: shared("layout") ?? null });
