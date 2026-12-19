// Accept into a new worktree: the dialog that says exactly where a contract's work will live before it starts.
// Opened by accept.js (part "accept-wt", props { issue, space } or { issue, machine }) when Accept's checkout is "worktree".
//   Machine this computer or any SSH machine Herdr knows (chips); the work, the worktree and the agent all live there
//   Repo    the space's repo, found from where its first terminal is; Change… picks another (this computer: Windows'
//           folder dialog; an SSH machine: a folder browser over herdr-core, folders.js)
//   Branch  editable; starts as the ticket's branch (Linear's branchName). Already checked out in a worktree → Open it
//           there. Pushed but not here → the worktree tracks origin/<branch>. Only local → reused. Otherwise new, from…
//   From    type to filter ("dev" → develop, develop2…, prefix matches first, then by latest commit); Enter takes the
//           first match; ▾ shows them all. Only refs that exist (after a git fetch). New branches don't track (--no-track).
//   Folder  where the worktree goes: <root>/<repo>/<branch> like Herdr's New worktree dialog (root: Herdr's
//           worktrees.directory, default ~/.herdr/worktrees). Editable; Browse… picks the folder it goes in (remembered
//           per machine in shared "crewdesk.accept.wtroot").
// Then a new space opens in the worktree with the agent and the ticket as its first message, plus where it branched from.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, run, closeOverlay, spaces, panes, machines, exec, appHome, readTextFile, shared, setShared, checking } from "herdr";
import { frame, stop, machineTag } from "./ui.js";
import { tr } from "./theme.js";
import { acceptConfig, fill, safeArgv, pick, permissionRow } from "./accept.js";
import { machineInfo, browserState, browse, folderBrowser, parentOf } from "./folders.js";

const ROOTS = "crewdesk.accept.wtroot";   // { [machine or ""]: folder the worktrees go in }
const REPOS = "crewdesk.accept.repo";     // { [machine or ""]: the repo last used there (its main checkout) }
const lastRepo = (on) => (shared(REPOS) ?? {})[on ?? ""] || null;
const rememberRepo = (on, path) => { if (path && lastRepo(on) !== path) setShared(REPOS, { ...(shared(REPOS) ?? {}), [on ?? ""]: path }); };

// ---------- git and folders (the same conventions as Herdr's worktree dialog) ----------
// place(), repoOf(), slug() and herdrRoot() are adapted from Herdr's shipped "worktree" mod (Apache License 2.0).
async function git(cwd, args, on, timeout) {
  const r = await exec("git", args, { cwd, on: on ?? undefined, ...(timeout ? { timeout } : {}) });
  return { ok: r.code === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? r.stdout ?? "").trim() };
}
function place(s) {
  const tabs = new Set((s?.tabs ?? []).map((c) => c.id));
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s?.folder || null;
}
async function repoOf(folder, on) {
  const top = await git(folder, ["rev-parse", "--show-toplevel"], on);
  const common = await git(folder, ["rev-parse", "--path-format=absolute", "--git-common-dir"], on);
  if (!top.ok || !common.ok) return null;
  const main = common.out.endsWith("/.git") ? common.out.slice(0, -5) : common.out;
  const parts = main.split("/");
  return { top: top.out, main, name: parts.at(-1) === ".bare" ? parts.at(-2) : parts.at(-1) };
}
const slug = (branch) => branch.normalize("NFC").replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "") || "branch";
async function herdrRoot(userHome) {
  const raw = await readTextFile(`${appHome()}/settings.json`).catch(() => null);
  let dir = "~/.herdr/worktrees";
  try { dir = (raw ? JSON.parse(raw) : {})?.worktrees?.directory ?? dir; } catch {}
  let p = String(dir).replace(/\\/g, "/");
  if (p === "~" || p.startsWith("~/")) p = userHome.replace(/\/$/, "") + p.slice(1);
  return p.replace(/\/+$/, "");
}
const tilde = (p, h) => (h && p?.replace(/\\/g, "/").startsWith(h) ? `~${p.replace(/\\/g, "/").slice(h.length)}` : p ?? "");
const age = (unix) => {
  const d = Date.now() / 1000 - unix;
  return d < 3600 ? `${Math.max(1, Math.round(d / 60))}m` : d < 86400 ? `${Math.round(d / 3600)}h` : d < 86400 * 60 ? `${Math.round(d / 86400)}d` : `${Math.round(d / 86400 / 30)}mo`;
};

// "dev" → develop, develop2, feature/dev-tools…: names (origin/ aside) starting with it first, then containing it;
// each group by latest commit (the list's own order)
function matches(branches, query, def) {
  const q = query.trim().toLowerCase();
  if (!q) return [branches.find((b) => b.name === def), ...branches.filter((b) => b.name !== def)].filter(Boolean);
  const scored = [];
  branches.forEach((b, k) => {
    const full = b.name.toLowerCase(), bare = full.replace(/^origin\//, "");
    const rank = bare.startsWith(q) || full.startsWith(q) ? 0 : bare.split(/[/_.-]/).some((w) => w.startsWith(q)) ? 1 : full.includes(q) ? 2 : -1;
    if (rank >= 0) scored.push({ b, rank, k });
  });
  return scored.sort((x, y) => x.rank - y.rank || x.k - y.k).map((s) => s.b);
}

// ---------- loading ----------
export function acceptWtInit(view, cx) {
  const p = props() ?? {};
  view.space = spaces().find((s) => s.id === p.space) ?? null;
  view.on = view.space ? view.space.machine ?? null : (p.machine || null);
  view.permission = p.permission ?? acceptConfig().permission ?? "default";     // this session's, chosen here
  view.branchInput = InputState.new({ value: p.issue?.branchName || p.issue?.identifier?.toLowerCase() || "", placeholder: "branch name" });
  view.branch = view.branchInput.value();
  view.branchInput.on("change", (_e, cx) => { view.branch = view.branchInput.value().trim(); syncPath(view); cx.notify(); });
  view.fromInput = InputState.new({ placeholder: "type to filter: dev, main, release…" });
  view.fromInput.on("change", (_e, cx) => {
    view.fromTyped = true; view.open = true;
    const v = view.fromInput.value().trim();
    view.from = view.branches?.some((b) => b.name === v) ? v : null;
    cx.notify();
  });
  view.fromInput.on("focus", (_e, cx) => { view.open = true; cx.notify(); });
  view.fromInput.on("submit", (_e, cx) => {
    const first = matches(view.branches ?? [], view.fromTyped ? view.fromInput.value() : "", view.defaultBranch)[0];
    if (first) choose(view, first.name);
    cx.notify();
  });
  view.pathInput = InputState.new({ placeholder: "the worktree's folder" });
  view.pathInput.on("change", (_e, cx) => { view.pathEdited = view.pathInput.value() !== view.autoPath; cx.notify(); });
  view.state = "loading";
  if (checking()) return;
  cx.spawn(async (cx) => { await load(view, cx, null); });
}

function choose(view, name) {
  view.from = name; view.fromTyped = false; view.open = false;
  view.fromInput.set_value(name);
}

function target(view) { return view.existing ?? (view.pathEdited ? view.pathInput.value().replace(/\\/g, "/").trim() : view.autoPath); }
function syncPath(view) {
  if (!view.repo) return;
  status(view);
  view.autoPath = `${view.root}/${view.repo.name}/${slug(view.branch || "branch")}`;
  if (!view.pathEdited) view.pathInput.set_value(view.autoPath);
}
// where the branch named in the box already is
function status(view) {
  const b = view.branch;
  view.local = Boolean(b) && (view.branches ?? []).some((x) => x.name === b && !x.remote);
  view.remote = Boolean(b) && (view.branches ?? []).some((x) => x.remote && x.name === `origin/${b}`);
  view.existing = (b && view.worktrees?.[b]) || null;
}

async function load(view, cx, folder) {
  view.state = "loading"; view.error = null; view.browse = null; cx.notify();
  try {
    if (!view.info) view.info = await machineInfo(view.on);
    view.userHome = view.info.home;
    view.root = (shared(ROOTS) ?? {})[view.on ?? ""] || await herdrRoot(view.userHome);
    const hasGit = await exec("git", ["--version"], { on: view.on ?? undefined }).then((r) => r.code === 0).catch(() => false);
    if (!hasGit) throw new Error(`Git isn't installed${view.on ? ` on ${view.on}` : " on this computer"}, so there's no worktree to make. Install Git (git-scm.com), or set Accept's checkout to "Same folder".`);
    // the repo: one just picked, else the one used last on this machine (every Accept, any ticket), else the space's
    view.repo = null;
    const remembered = lastRepo(view.on);
    for (const f of [folder, remembered, place(view.space)].filter(Boolean)) {
      view.folder = f;
      view.repo = await repoOf(f, view.on);
      if (view.repo) break;
    }
    if (!view.repo) { view.folder = folder ?? remembered ?? place(view.space) ?? view.userHome; view.state = "norepo"; cx.notify(); return; }
    view.fromMemory = !folder && remembered && view.folder === remembered;
    if (folder) rememberRepo(view.on, view.repo.main);     // picked with Change…: kept for next time
    await scan(view, cx);
  } catch (e) { view.state = "error"; view.error = String(e?.message ?? e); cx.notify(); }
}

// fetch, then read the branches, the default branch and the existing worktrees
async function scan(view, cx) {
  const { repo, on } = view;
  view.fetching = true; cx.notify();
  const fetched = await git(repo.top, ["fetch", "--prune", "--quiet", "origin"], on, 120000).catch(() => ({ ok: false }));
  view.fetching = false;
  view.fetchNote = fetched.ok ? null : "Couldn't fetch from origin: showing what this checkout already knows.";

  const refs = await git(repo.top, ["for-each-ref", "--sort=-committerdate", "--format=%(refname)%09%(refname:short)%09%(committerdate:unix)%09%(objectname:short)", "refs/heads", "refs/remotes"], on);
  view.branches = refs.out.split("\n").filter(Boolean).map((l) => l.split("\t"))
    .filter(([full, short]) => !full.endsWith("/HEAD") && short !== "origin")
    .map(([full, name, at, sha]) => ({ name, remote: full.startsWith("refs/remotes/"), at: Number(at) || 0, sha }));

  const head = await git(repo.top, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"], on);
  const names = new Set(view.branches.map((b) => b.name));
  view.defaultBranch = head.ok && names.has(head.out) ? head.out
    : ["origin/main", "origin/master", "main", "master"].find((n) => names.has(n)) ?? view.branches[0]?.name ?? null;
  if (!view.from || !names.has(view.from)) { view.from = view.defaultBranch; view.fromInput.set_value(view.from ?? ""); view.fromTyped = false; }

  const list = await git(repo.main, ["worktree", "list", "--porcelain"], on);
  view.worktrees = {};
  for (const block of list.out.split(/\n\n+/)) {
    const lines = block.split("\n");
    const br = lines.find((l) => l.startsWith("branch refs/heads/"))?.slice(18);
    const wt = lines.find((l) => l.startsWith("worktree "))?.slice(9);
    if (br && wt) view.worktrees[br] = wt;
  }
  syncPath(view);
  view.state = "ready";
  cx.notify();
}

function switchMachine(view, cx, name) {
  if ((name ?? null) === view.on) return;
  view.on = name ?? null;
  // that machine's space: the last one used, if it's there, else its first
  const mine = spaces().filter((s) => (s.machine ?? null) === view.on);
  view.space = mine.find((s) => s.id === acceptConfig().lastSpace) ?? mine[0] ?? null;
  Object.assign(view, { info: null, repo: null, branches: null, worktrees: null, from: null, pathEdited: false, browse: null });
  cx.spawn(async (cx) => { await load(view, cx, null); });
}

// ---------- accepting ----------
async function go(view, cx) {
  const issue = props().issue;
  const cfg = acceptConfig();
  const argv = safeArgv(cfg.agent, view.permission);
  const name = fill(cfg.tab, issue).slice(0, 80);
  view.busy = true; view.error = null; cx.notify();
  try {
    const branch = view.branch;
    const ok = await git(view.repo.top, ["check-ref-format", "--branch", branch], view.on);
    if (!ok.ok) throw new Error(`"${branch}" isn't a valid branch name.`);
    let path = view.existing, how;
    if (path) how = `the existing worktree for ${branch}`;
    else {
      path = target(view);
      if (!path) throw new Error("Choose the worktree's folder.");
      const add = view.local ? ["worktree", "add", path, branch]
        : view.remote ? ["worktree", "add", "--track", "-b", branch, path, `origin/${branch}`]
        : ["worktree", "add", "--no-track", "-b", branch, path, view.from];
      const r = await git(view.repo.top, add, view.on, 600000);
      if (!r.ok) throw new Error(r.err || "git worktree add failed.");
      const sha = view.branches.find((b) => b.name === view.from)?.sha;
      how = view.local ? `the existing local branch ${branch}` : view.remote ? `origin/${branch} (already pushed)` : `${view.from}${sha ? ` at ${sha}` : ""}`;
    }
    // the worktree line is optional (setup: "Tell the agent where its worktree is")
    const task = `${fill(cfg.message, { ...issue, branchName: branch })}${cfg.worktreeNote === false ? "" : `\n\nYou are in a git worktree at ${path} on branch ${branch}, from ${how}.`}`;
    // a space already showing that folder gets the tab; otherwise a new space opens there (unnamed: it nests under its repo)
    const norm = (p) => (p ?? "").replace(/\\/g, "/").toLowerCase();
    const shown = spaces().find((s) => (s.machine ?? null) === view.on && norm(place(s)).startsWith(norm(path)));
    rememberRepo(view.on, view.repo.main);     // the repo this Accept used is next time's starting point
    if (shown) run("tab.new", { space: shown.id, name, argv, task });
    else run("space.new", { folder: path, machine: view.on ?? "", tab: name, argv, task });
    closeOverlay(props().overlay);
  } catch (e) { view.error = String(e?.message ?? e); }
  view.busy = false; cx.notify();
}

// pick a folder in the in-dialog browser, on this computer or an SSH machine (view.browse = "repo" | "path"): drives,
// a path box for typing an absolute folder, and Windows' own dialog as a button when local
function pickFolderFor(view, cx, which, start) {
  if (view.browse === which) { view.browse = null; cx.notify(); return; }
  view.browse = which;
  view.browser = browserState(view.on, view.info.os, start);
  cx.spawn(async (cx) => { await browse(view.browser, cx, start); });
  cx.notify();
}
function useFolder(view, cx, which, folder) {
  view.browse = null;
  if (which === "repo") { cx.spawn(async (cx) => { await load(view, cx, folder); }); return; }
  setShared(ROOTS, { ...(shared(ROOTS) ?? {}), [view.on ?? ""]: folder });
  view.root = folder;
  view.pathEdited = false;
  view.autoPath = `${folder}/${slug(view.branch || "branch")}`;
  view.pathInput.set_value(view.autoPath);
  view.pathEdited = true;     // the chosen folder + branch, kept even if the repo name would differ
  cx.notify();
}

// ---------- drawing ----------
const btn = (t, id, label, act, opts = {}) => div().id(id).h(opts.h ?? 26).px(10).flex_none().flex().items_center().rounded(3)
  .border(2).border_color(opts.gold ? t.input : t.border).bg(opts.gold ? t.selected : t.popover)
  .text_size(12).text_color(opts.off ? t.dim : t.foreground).when(!opts.off, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(act))
  .when(Boolean(opts.tip), (el) => el.tooltip(opts.tip)).on_mouse_down("left", stop).child(label);
const field = (t, label, value) => h_flex().gap(8).items_start()
  .child(div().w(56).flex_none().pt(5).text_size(12).text_color(t.input).child(label))
  .child(div().flex_1().min_w(0).child(value));
const box = (t, state, extra) => h_flex().flex_1().min_w(0).h(26).px(6).items_center().rounded(3).border(2).border_color(t.border).bg(t.background)
  .child(Input.new(state).flex_1().h_full().text_size(12).text_color(t.foreground)).when(Boolean(extra), (el) => el.child(extra));

export function acceptWtWindow(view, t) {
  const issue = props()?.issue ?? {};
  const body = v_flex().gap(10)
    .child(h_flex().gap(8).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(14).text_color(t.foreground).child(tr("Start {id} in a worktree", { id: issue.identifier })))
      .child(div().text_size(12).text_color(t.dim).child("Esc")))
    .child(div().min_w(0).truncate().text_size(12).text_color(t.muted).child(issue.title ?? ""));

  // the machine: this computer or an SSH one
  body.child(field(t, "Machine", h_flex().flex_wrap().gap(4).children([{ name: null, layout: "ready" }, ...machines().filter((m) => m.name)].map((m) => {
    const on = (m.name ?? null) === view.on, ok = m.layout !== "unavailable";
    return div().id(`wt-m-${m.name ?? "local"}`).h(24).px(8).flex().items_center().rounded(3).border(2)
      .border_color(on ? t.input : t.border).bg(on ? t.selected : t.popover).text_size(12).text_color(ok ? t.foreground : t.dim)
      .when(ok && !on, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => switchMachine(view, cx, m.name)))
      .when(!ok, (el) => el.tooltip("Unreachable right now"))
      .on_mouse_down("left", stop).child(m.name ? `⇄ ${m.name}` : "This computer");
  }))));

  if (view.state === "loading") body.child(div().text_size(12).text_color(t.dim).child(view.fetching ? "Fetching branches from origin…" : view.on ? `Connecting to ${view.on}…` : "Finding the repo…"));
  if (view.state === "error") body.child(div().text_size(12).text_color(t.blocked).child(view.error));

  const repoRow = (text) => field(t, "Repo", v_flex().gap(4)
    .child(h_flex().gap(6).items_center()
      .child(div().flex_1().min_w(0).truncate().pt(5).text_size(12).text_color(view.repo ? t.foreground : t.blocked).child(text))
      .child(btn(t, "wt-repo", "Change…", (_e, cx) => pickFolderFor(view, cx, "repo", view.repo?.top ?? view.folder ?? view.userHome),
        { tip: view.on ? `Browse ${view.on}'s folders` : "Pick the repo's folder" })))
    .when(view.browse === "repo", (el) => el.child(folderBrowser(t, "wt-rb", view.browser, (p, cx) => useFolder(view, cx, "repo", p), "Use this repo"))));

  if (view.state === "norepo") body.child(repoRow(`${tilde(view.folder, view.userHome)} isn't in a git repo: choose the repo`));

  if (view.state === "ready") {
    const list = matches(view.branches, view.fromTyped ? view.fromInput.value() : "", view.defaultBranch).slice(0, 200);
    const cur = view.branches.find((b) => b.name === view.from);
    const fresh = !view.existing && !view.local && !view.remote;

    body.child(repoRow(`${tilde(view.repo.main, view.userHome)}${view.fromMemory ? "  · last used" : ""}`));
    body.child(field(t, "Branch", v_flex().gap(2)
      .child(box(t, view.branchInput, div().flex_none().pl(6).text_size(12)
        .text_color(view.existing ? t.done : view.remote || view.local ? t.working : t.dim)
        .child(!view.branch ? "" : view.existing ? "has a worktree" : view.remote ? "on origin" : view.local ? "exists here" : "new")))
      .when(view.branch !== (issue.branchName || ""), (el) => el.child(div().text_size(12).text_color(t.dim).child(`Linear's: ${issue.branchName || "none"}`)))));

    if (fresh) {
      body.child(field(t, "From", v_flex().gap(4)
        .child(h_flex().gap(6).items_center()
          .child(box(t, view.fromInput, div().id("wt-from-toggle").flex_none().pl(6).cursor_pointer().text_size(12).text_color(t.dim)
            .on_mouse_down("left", stop).on_click((_e, cx) => { view.open = !view.open; view.fromTyped = false; cx.notify(); })
            .child(view.open ? "▴" : "▾")))
          .child(div().flex_none().text_size(12).text_color(t.dim).child(cur ? `${age(cur.at)} · ${cur.sha}` : ""))
          .child(btn(t, "wt-fetch", view.fetching ? "…" : "↻", (_e, cx) => cx.spawn(async (cx) => { await scan(view, cx); }), { tip: "Fetch again" })))
        .when(Boolean(view.open), (el) => el.child(v_flex().id("wt-branches").h(160).flex_none().overflow_y_scrollbar()
          .rounded(3).border(1).border_color(t.border).bg(t.background)
          .children(list.map((b, k) => h_flex().id(`wt-b-${k}`).h(22).flex_none().px(6).gap(6).items_center().cursor_pointer()
            .when(b.name === view.from, (r) => r.bg(t.selected)).hover((s) => s.bg(t.hover))
            .on_mouse_down("left", stop).on_click((_e, cx) => { choose(view, b.name); cx.notify(); })
            .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(b.name))
            .when(b.name === view.defaultBranch, (r) => r.child(div().text_size(12).text_color(t.input).child("default")))
            .child(div().flex_none().text_size(12).text_color(t.dim).child(`${age(b.at)} · ${b.sha}`))))
          .when(!list.length, (l) => l.child(div().px(6).py(4).text_size(12).text_color(t.dim).child("No branch matches.")))))
        .when(!view.from, (el) => el.child(div().text_size(12).text_color(t.blocked).child("Pick a branch from the list (Enter takes the first match).")))));
    } else {
      body.child(field(t, "From", div().pt(5).text_size(12).text_color(t.dim).child(
        view.existing ? "nothing new: the agent joins the worktree that's already there"
          : view.remote ? `origin/${view.branch}: it was pushed before, so the worktree follows it`
          : `the local branch ${view.branch}, as it is`)));
    }
    if (view.fetchNote) body.child(div().text_size(12).text_color(t.blocked).child(view.fetchNote));

    body.child(field(t, "Folder", view.existing
      ? div().pt(5).min_w(0).truncate().text_size(12).text_color(t.foreground).child(tilde(view.existing, view.userHome))
      : v_flex().gap(4)
        .child(h_flex().gap(6).items_center()
          .child(box(t, view.pathInput))
          .child(btn(t, "wt-root", "Browse…", (_e, cx) => pickFolderFor(view, cx, "path", parentOf(target(view) || view.root)),
            { tip: view.on ? `Browse ${view.on}'s folders: the worktree goes inside the one you pick` : "Pick the folder the worktree goes in: click through, switch drives or type a full path" })))
        .when(view.browse === "path", (el) => el.child(folderBrowser(t, "wt-pb", view.browser, (p, cx) => useFolder(view, cx, "path", p), "Put it in here")))));
  }

  if (view.error && view.state !== "error") body.child(div().text_size(12).text_color(t.blocked).child(view.error));
  // this session's permissions, last thing before Accept
  body.child(permissionRow(t, "wt-perm", view.permission, (key, cx) => { view.permission = key; cx.notify(); }));
  const ready = view.state === "ready" && !view.busy && Boolean(view.branch) && (view.existing || view.local || view.remote || view.from);
  body.child(h_flex().justify_end().gap(8).pt(2)
    .child(btn(t, "wt-back", "← Back", () => { closeOverlay(props().overlay); pick(props().issue, view.permission); },
      { tip: "Choose another space or machine; the setup (agent, checkout, message) is one more Back away" }))
    .child(div().flex_1())
    .child(btn(t, "wt-cancel", "Cancel", () => closeOverlay(props().overlay)))
    .child(btn(t, "wt-go", view.busy ? "Starting…" : view.existing ? "Open it" : tr("Accept"),
      (_e, cx) => cx.spawn(async (cx) => { await go(view, cx); }), { gold: true, off: !ready })));

  return div().id("accept-wt").size_full().bg(t.popover).p(8)
    .child(v_flex().id("wt-scroll").size_full().overflow_y_scrollbar().child(frame(t, "wt-f", body, { pad: 12 })));
}
