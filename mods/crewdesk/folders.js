// Choosing a folder on any machine. This computer: the system's own folder picker (pickFolder, the Windows dialog).
// An SSH machine: pickFolder can't see its disk, so a small browser lists its folders over herdr-core (exec on that
// machine): type or paste a path, go up, click into a folder, "Use this folder".
// Also the "accept-folder" dialog: start a ticket's agent in a new space in a chosen folder on a chosen machine
// (props { issue, machine }), for machines with no space yet or a folder no space shows.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, home, pickFolder, props, run, closeOverlay, checking, shared, setShared, window as win } from "herdr";
import { frame, stop, machineTag } from "./ui.js";
import { tr } from "./theme.js";

// "/"-separated, no trailing slash, except a root: "/" or a drive's "C:/" ("C:" alone means the drive's
// *current* folder on Windows, which is how Up used to jump back to where it came from)
const norm = (p) => {
  const n = String(p ?? "").trim().replace(/\\/g, "/").replace(/(.)\/+$/, "$1");
  return /^[A-Za-z]:$/.test(n) ? `${n}/` : n;
};
const isRoot = (p) => /^[A-Za-z]:\/$/.test(norm(p)) || norm(p) === "/";
export const parentOf = (p) => {
  const n = norm(p);
  if (isRoot(n)) return n;
  const i = n.lastIndexOf("/");
  return i <= 0 ? "/" : norm(n.slice(0, i));
};
const join = (a, b) => (norm(a).endsWith("/") ? `${norm(a)}${b}` : `${norm(a)}/${b}`);
const psq = (s) => `'${String(s).replace(/'/g, "''")}'`;

// which shell a machine answers to ("sh" or "ps"), and its home folder
export async function machineInfo(on) {
  if (!on) return { os: (win()?.platform ?? "windows") === "windows" ? "ps" : "sh", home: norm(home()), local: true };
  try {
    const r = await exec("sh", ["-c", 'printf %s "$HOME"'], { on, timeout: 15000 });
    if (r.code === 0 && r.stdout.trim()) return { os: "sh", home: norm(r.stdout.trim()) };
  } catch {}
  const r = await exec("powershell.exe", ["-NoProfile", "-Command", "[Console]::Write($HOME)"], { on, timeout: 15000 });
  if (r.code !== 0 || !r.stdout.trim()) throw new Error(`Couldn't reach ${on}'s home folder.`);
  return { os: "ps", home: norm(r.stdout.trim()) };
}

async function listDirs(on, os, path) {
  if (os === "sh") {
    const r = await exec("sh", ["-c", 'cd "$1" 2>/dev/null || exit 3; pwd; ls -1Ap | grep "/$"', "sh", path], { on, timeout: 15000 });
    if (r.code === 3) throw new Error("No such folder there.");
    const [cwd, ...dirs] = r.stdout.split("\n").filter(Boolean);
    return { path: norm(cwd), dirs: dirs.map((d) => d.replace(/\/$/, "")) };
  }
  const ps = `$p = Resolve-Path -LiteralPath ${psq(path)} -ErrorAction Stop; [Console]::Out.WriteLine($p.Path); ` +
    `Get-ChildItem -LiteralPath $p.Path -Directory -ErrorAction SilentlyContinue | ForEach-Object { [Console]::Out.WriteLine($_.Name) }`;
  const r = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { on: on ?? undefined, timeout: 15000 });
  if (r.code !== 0) throw new Error("No such folder there.");
  const [cwd, ...dirs] = r.stdout.split(/\r?\n/).filter(Boolean);
  return { path: norm(cwd), dirs };
}

// a Windows machine's drives ("C:/", "D:/"…); none on Linux/macOS (one tree from "/")
async function listDrives(on, os) {
  if (os === "sh") return [];
  const r = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    "Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Root } | ForEach-Object { [Console]::Out.WriteLine($_.Root) }"],
  { on: on ?? undefined, timeout: 15000 }).catch(() => null);
  return r?.code === 0 ? r.stdout.split(/\r?\n/).filter(Boolean).map(norm) : [];
}

// ---------- the in-dialog browser (this computer and SSH machines alike) ----------
// st: { on, os, path, dirs, drives, loading, error, input }; create with browserState() in init or a handler (it makes an InputState)
export function browserState(on, os, start) {
  const st = { on, os, path: norm(start), dirs: [], loading: false, error: null,
    input: InputState.new({ value: norm(start), placeholder: os === "sh" ? "an absolute folder, e.g. /home/me/projects" : "an absolute folder, e.g. D:\\projects" }) };
  return st;
}
export async function browse(st, cx, path) {
  st.loading = true; st.error = null; cx.notify();
  if (!st.drives) st.drives = await listDrives(st.on, st.os);
  try {
    const r = await listDirs(st.on, st.os, path ?? st.input.value());
    st.path = r.path; st.dirs = r.dirs.sort((a, b) => a.localeCompare(b)); st.input.set_value(r.path);
  } catch (e) { st.error = String(e?.message ?? e); }
  st.loading = false; cx.notify();
}

export function folderBrowser(t, id, st, onUse, useLabel = "Use this folder") {
  if (!st.wired) { st.wired = true; st.input.on("submit", (_e, cx) => cx.spawn(async (cx) => { await browse(st, cx); })); }
  const btn = (bid, label, act, gold) => div().id(bid).h(24).px(8).flex_none().flex().items_center().rounded(3).cursor_pointer()
    .border(2).border_color(gold ? t.input : t.border).bg(gold ? t.selected : t.popover).text_size(12).text_color(t.foreground)
    .hover((s) => s.bg(t.hover)).on_mouse_down("left", stop).on_click(act).child(label);
  const drive = (st.path.match(/^[A-Za-z]:/)?.[0] ?? "").toUpperCase();
  const atRoot = isRoot(st.path);
  return v_flex().gap(4).p(6).rounded(3).border(1).border_color(t.border).bg(t.background)
    // the machine's drives, like Windows' own dialog: C: D: …
    .when((st.drives ?? []).length > 1, (el) => el.child(h_flex().flex_wrap().gap(4).items_center()
      .child(div().text_size(12).text_color(t.dim).child("Drive"))
      .children(st.drives.map((d) => {
        const on = d.slice(0, 2).toUpperCase() === drive;
        return div().id(`${id}-drv-${d[0]}`).h(22).px(8).flex().items_center().rounded(3).cursor_pointer().border(2)
          .border_color(on ? t.input : t.border).bg(on ? t.selected : t.popover).text_size(12).text_color(t.foreground)
          .hover((s) => s.bg(t.hover)).on_mouse_down("left", stop)
          .on_click((_e, cx) => cx.spawn(async (cx) => { await browse(st, cx, d); }))
          .child(d.slice(0, 2).toUpperCase());
      }))))
    .child(h_flex().gap(4).items_center()
      .child(div().id(`${id}-up`).h(24).px(8).flex_none().flex().items_center().rounded(3).border(2).border_color(t.border)
        .bg(t.popover).text_size(12).text_color(atRoot ? t.dim : t.foreground)
        .tooltip(atRoot ? "Already at the top of this drive: pick another drive" : "Up one folder")
        .when(!atRoot, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => cx.spawn(async (cx) => { await browse(st, cx, parentOf(st.path)); })))
        .on_mouse_down("left", stop).child("↑"))
      .child(h_flex().flex_1().min_w(0).h(24).px(6).items_center().rounded(3).border(1).border_color(t.border).bg(t.popover)
        .child(Input.new(st.input).flex_1().h_full().text_size(12).text_color(t.foreground)))
      .child(btn(`${id}-go`, "Go", (_e, cx) => cx.spawn(async (cx) => { await browse(st, cx); }))))
    .child(v_flex().id(`${id}-list`).h(150).flex_none().overflow_y_scrollbar()
      .when(st.loading, (el) => el.child(div().px(6).py(4).text_size(12).text_color(t.dim).child("Reading folders…")))
      .when(Boolean(st.error), (el) => el.child(div().px(6).py(4).text_size(12).text_color(t.blocked).child(st.error)))
      .when(!st.loading && !st.error && !st.dirs.length, (el) => el.child(div().px(6).py(4).text_size(12).text_color(t.dim).child("No folders inside.")))
      .children(st.loading ? [] : st.dirs.map((d, k) => h_flex().id(`${id}-d-${k}`).h(22).px(6).gap(6).items_center().cursor_pointer()
        .hover((s) => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click((_e, cx) => cx.spawn(async (cx) => { await browse(st, cx, join(st.path, d)); }))
        .child(div().text_size(12).text_color(t.input).child("▸"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(d)))))
    .child(h_flex().gap(6).items_center()
      // this computer: Windows' own folder dialog too, for those who prefer it
      .when(!st.on && st.os === "ps", (el) => el.child(btn(`${id}-sys`, "Windows dialog…", (_e, cx) => cx.spawn(async (cx) => {
        const f = await pickLocal(useLabel);
        if (f) onUse(f, cx);
      }))))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(st.path))
      // a path typed (or pasted) in the box counts without pressing Go: it is checked first, then used
      .child(btn(`${id}-use`, useLabel, (_e, cx) => {
        const typed = norm(st.input.value());
        if (!typed || typed === st.path) return onUse(st.path, cx);
        cx.spawn(async (cx) => { await browse(st, cx, typed); if (!st.error) onUse(st.path, cx); });
      }, true)));
}

// this computer: the system dialog; resolves with a /-separated path or null
export async function pickLocal(prompt) {
  const f = await pickFolder({ prompt }).catch(() => null);
  return f ? norm(f) : null;
}

// ---------- "accept-folder": a new space in a folder on a machine, with the ticket's agent ----------
// the folder last started in on each machine (shared with the worktree dialog's repo memory): opened first next time
const LAST = "crewdesk.accept.repo";
const lastFolder = (on) => (shared(LAST) ?? {})[on ?? ""] || null;

export function acceptFolderInit(view, cx) {
  view.on = props()?.machine ?? null;
  view.st = null;
  view.last = lastFolder(view.on);
  view.permission = props()?.permission ?? null;     // this session's (null until picked: the setup's default)
  if (checking()) return;
  cx.spawn(async (cx) => {
    try {
      const info = await machineInfo(view.on);
      const first = view.last ?? info.home;
      view.st = browserState(view.on, info.os, first);
      await browse(view.st, cx, first);
      // the remembered folder is gone: start at home instead
      if (view.st.error && first !== info.home) { view.last = null; view.st = browserState(view.on, info.os, info.home); await browse(view.st, cx, info.home); }
    } catch (e) { view.error = String(e?.message ?? e); }
    cx.notify();
  });
}

// permissionRow and defaultPermission come from accept.js through main.js (this module doesn't import accept.js)
export function acceptFolderWindow(view, t, launchIn, permissionRow, defaultPermission) {
  const issue = props()?.issue ?? {};
  const perm = view.permission ?? defaultPermission ?? "default";
  const start = (folder) => {
    setShared(LAST, { ...(shared(LAST) ?? {}), [view.on ?? ""]: folder });
    closeOverlay(props().overlay);
    launchIn(issue, { machine: view.on, folder, permission: perm });
  };
  const body = v_flex().gap(10)
    .child(h_flex().gap(8).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(14).text_color(t.foreground).child(tr("Start {id}", { id: issue.identifier })))
      .child(div().text_size(12).text_color(t.dim).child("Esc")))
    .child(h_flex().gap(6).items_center()
      .child(div().text_size(12).text_color(t.muted).child("A new space in a folder on"))
      .child(view.on ? machineTag(t, view.on) : div().text_size(12).text_color(t.foreground).child("this computer")));
  if (permissionRow) body.child(permissionRow(t, "af-perm", perm, (key, cx) => { view.permission = key; cx.notify(); }));
  if (view.error) body.child(div().text_size(12).text_color(t.blocked).child(view.error));
  else if (!view.st) body.child(div().text_size(12).text_color(t.dim).child("Connecting…"));
  else body
    // one click back to where the last agent went
    .when(Boolean(view.last), (el) => el.child(h_flex().gap(6).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(`Last used: ${view.last}`))
      .child(div().id("af-last").h(26).px(10).flex_none().flex().items_center().rounded(3).cursor_pointer()
        .border(2).border_color(t.input).bg(t.selected).text_size(12).text_color(t.foreground).hover((s) => s.bg(t.hover))
        .on_mouse_down("left", stop).on_click(() => start(view.last)).child("Start in last used"))))
    .child(div().text_size(12).text_color(t.muted).child(view.last ? "Or pick another folder:" : "Pick the folder (usually the repo): click through, switch drives, or type its full path."))
    .child(folderBrowser(t, "af", view.st, (path) => start(path), "Start here"));
  body.child(h_flex().justify_end().child(div().id("af-cancel").h(26).px(10).flex().items_center().rounded(3).cursor_pointer()
    .border(2).border_color(t.border).text_size(12).text_color(t.foreground).hover((s) => s.bg(t.hover))
    .on_mouse_down("left", stop).on_click(() => closeOverlay(props().overlay)).child("Cancel")));
  return div().id("accept-folder").size_full().bg(t.popover).p(8)
    .child(v_flex().id("af-scroll").size_full().overflow_y_scrollbar().child(frame(t, "af-f", body, { pad: 12 })));
}
