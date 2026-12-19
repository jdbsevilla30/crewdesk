// Linear (part "board"): your Linear tickets, from any view, project, team or My issues URL.
//   Taken by  the agents working on a ticket, matched from real data: the pane's git branch equals the ticket's branch
//             name, or the ticket ID appears in the branch, the session title or the tab name.
// Click a ticket: open it in Linear · right-click: copy its ID · click an agent: go to it.
// The API key: secrets.js. tools/linear-connect.ps1 asks for it in a tab on THIS PC and saves it DPAPI-encrypted to
// %LOCALAPPDATA%\Crewdesk\linear.key; here it is decrypted in memory and sent only to api.linear.app, from this PC,
// for spaces on every machine. It isn't tied to any space; only Disconnect (which asks first) removes it.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, run, shared, setShared, appHome, panes, notify, checking, window as win } from "herdr";
import { crew, STATE } from "./model.js";
import { frame, crest, pip, iconButton, stop } from "./ui.js";
import { openCommand } from "./command.js";
import { tr } from "./theme.js";
import { acceptContract, acceptConfig, openSetup, acceptChoose } from "./accept.js";
import { readSecret, connectSecret, forgetSecret, ensureDataDir, secretsSupported } from "./secrets.js";
import { demoOn, setDemo, DEMO_KEY, demoBoard, demoGql } from "./demo.js";
import { prefs, stageOf, visible, labelFilterOn, STAGES, TYPE_ORDER, loadWorkspace, workflowPanel, workflowInit } from "./linearconfig.js";

const SOURCE = "crewdesk.linear.source";          // the Linear URL
const GROUPING = "crewdesk.linear.group";         // "board" (the workflow's own columns) | "stage" (four buckets)
const FOLDED = "crewdesk.linear.folded";          // { [group id]: true | false } overrides of the default fold
export const SUMMARY = "crewdesk.linear.summary"; // { open, name }: for a theme's own badge or summary
const ENDPOINT = "https://api.linear.app/graphql";
const REFRESH_MS = 5 * 60 * 1000;

// [rank letter, plain priority (Common Tongue), colour]
const RANK = { 1: ["S", "Urgent", "#ff6f7d"], 2: ["A", "High", "#f2c94c"], 3: ["B", "Medium", "#6fa8ff"], 4: ["C", "Low", "#9aa3cf"], 0: ["–", "No priority", "#6c77b5"] };
// the Stage view's order (stages and their meaning: linearconfig.js)
const STAGE_ORDER = ["taken", "turned", "posted", "cleared"];

// ---------- the key: secrets.js (always this PC, never tied to a space) ----------
const readKey = () => readSecret("linear");

// ---------- the source URL ----------
// what the board shows: the sample tickets in demo mode (demo.js), else the saved Linear URL
const currentSource = () => (demoOn() ? { kind: "demo" } : parseSource(shared(SOURCE)));
export function parseSource(url) {
  const m = String(url ?? "").trim().match(/linear\.app\/([^/]+)\/([^?#]*)/i);
  if (!m) return null;
  const rest = m[2].replace(/\/+$/, "");
  let x;
  if ((x = rest.match(/^view\/(?:.*-)?([0-9a-f]{6,})$/i))) return { kind: "view", id: x[1] };
  if ((x = rest.match(/^project\/(?:.*-)?([0-9a-z]{6,})(?:\/.*)?$/i))) return { kind: "project", id: x[1] };
  if ((x = rest.match(/^team\/([A-Za-z0-9]+)(?:\/([a-z-]+))?/i))) return { kind: "team", key: x[1].toUpperCase(), scope: (x[2] || "all").toLowerCase() };
  if (/^my-issues/i.test(rest)) return { kind: "mine" };
  return null;
}

const FIELDS = `nodes { id identifier title url priority branchName updatedAt dueDate description team { id key name }
  state { id name type color position } assignee { name displayName } labels(first: 10) { nodes { id name color } } project { name } }`;
// canceled and duplicate are Linear's own status types (every workspace has them); fetched only when the person asks
const LIVE = () => (prefs().showCanceled ? "" : `state: { type: { nin: ["canceled", "duplicate"] } }`);
const missing = (what) => { throw new Error(`${what} isn't there any more, or this key can't see it. Use Source to pick another.`); };

function request(src) {
  if (src.kind === "view") return {
    query: `query($id: String!) { customView(id: $id) { name issues(first: 150, orderBy: updatedAt) { ${FIELDS} } } }`,
    variables: { id: src.id }, pick: (d) => (d.customView ? { name: d.customView.name, issues: d.customView.issues?.nodes ?? [] } : missing("That view")),
  };
  if (src.kind === "project") return {
    query: `query($id: String!) { project(id: $id) { name } issues(first: 150, orderBy: updatedAt, filter: { project: { slugId: { eq: $id } }, ${LIVE()} }) { ${FIELDS} } }`,
    variables: { id: src.id }, pick: (d) => (d.project ? { name: d.project.name, issues: d.issues?.nodes ?? [] } : missing("That project")),
  };
  if (src.kind === "team") {
    // the URL's own scope words (Linear's: active, backlog, all) map to Linear's status types
    const types = { active: ["unstarted", "started"], backlog: ["backlog", "triage"] }[src.scope];
    const state = types ? `state: { type: { in: ${JSON.stringify(types)} } }` : LIVE();
    return {
      query: `query($key: String!) { teams(filter: { key: { eq: $key } }) { nodes { name } } issues(first: 150, orderBy: updatedAt, filter: { team: { key: { eq: $key } }, ${state} }) { ${FIELDS} } }`,
      variables: { key: src.key }, pick: (d) => (d.teams?.nodes?.length
        ? { name: `${d.teams.nodes[0].name}${types ? ` · ${src.scope}` : ""}`, issues: d.issues?.nodes ?? [] }
        : missing(`A team with the key ${src.key}`)),
    };
  }
  return {
    query: `{ issues(first: 150, orderBy: updatedAt, filter: { assignee: { isMe: { eq: true } }, ${LIVE()} }) { ${FIELDS} } }`,
    variables: {}, pick: (d) => ({ name: "My issues", issues: d.issues?.nodes ?? [] }),
  };
}

async function gql(key, query, variables) {
  if (key === DEMO_KEY) return demoGql(query, variables);
  const res = await fetch(ENDPOINT, {
    method: "POST", headers: { Authorization: key, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  if (res.status === 401) throw Object.assign(new Error("Linear refused the saved key."), { auth: true });
  if (res.status === 429) throw new Error("Linear's rate limit is reached; it will refresh later.");
  const body = await res.json().catch(() => null);
  if (body?.errors?.length) {
    const msg = body.errors.map((e) => e.extensions?.userPresentableMessage || e.message).join("; ");
    // a read-only key: say what to do about it
    if (/permission|scope|forbidden|not authorized|read.?only/i.test(msg) || res.status === 403)
      throw new Error(`Linear won't let this key make changes (${msg}). Disconnect (Source › Disconnect) and connect again with a key that has Write access.`);
    throw new Error(msg);
  }
  if (res.status === 403) throw new Error("Linear won't let this key make changes. Reconnect with a key that has Write access.");
  if (!res.ok || !body?.data) throw new Error(`Linear answered ${res.status}.`);
  return body.data;
}

async function load(key, src) {
  if (src.kind === "demo") return demoBoard();
  const req = request(src);
  return req.pick(await gql(key, req.query, req.variables));
}

// ---------- changing a contract: status and assignee (issueUpdate) ----------
// the team's workflow states (its board's columns) and members, fetched when a menu first opens for that team
async function teamInfo(view, teamId) {
  view.teams ??= {};
  if (view.teams[teamId]) return view.teams[teamId];
  const d = await gql(view.key, `query($id: String!) { viewer { id } team(id: $id) {
    states { nodes { id name type color position } }
    members(first: 250) { nodes { id name displayName active } } } }`, { id: teamId });
  const info = {
    me: d.viewer.id,
    states: d.team.states.nodes.filter((s) => !["duplicate"].includes(s.type))
      .sort((a, b) => (TYPE_ORDER[a.type] ?? 5) - (TYPE_ORDER[b.type] ?? 5) || a.position - b.position),
    members: d.team.members.nodes.filter((m) => m.active !== false).sort((a, b) => (a.displayName || a.name).localeCompare(b.displayName || b.name)),
  };
  view.teams[teamId] = info;
  return info;
}

async function updateIssue(view, cx, issue, input, what) {
  view.saving = issue.identifier; cx.notify();
  try {
    const d = await gql(view.key, `mutation($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) {
      success issue { updatedAt state { id name type color position } assignee { name displayName } } } }`, { id: issue.id, input });
    if (!d.issueUpdate?.success) throw new Error("Linear didn't save the change.");
    Object.assign(issue, d.issueUpdate.issue);     // the card and its column follow at once
    notify({ title: `${issue.identifier}: ${what}`, level: "info", timeout: 2000 });
  } catch (e) {
    notify({ title: `Couldn't change ${issue.identifier}`, body: String(e?.message ?? e), level: "error", timeout: 8000 });
  }
  view.saving = null; view.menu = null; cx.notify();
}

function openMenu(view, cx, issue, kind) {
  if (view.menu?.id === issue.identifier && view.menu.kind === kind) { view.menu = null; cx.notify(); return; }
  view.menu = { id: issue.identifier, kind, loading: true, error: null };
  view.memberFilter.set_value("");
  cx.notify();
  cx.spawn(async (cx) => {
    try { await teamInfo(view, issue.team.id); } catch (e) { if (view.menu) view.menu.error = String(e?.message ?? e); }
    if (view.menu) view.menu.loading = false;
    cx.notify();
  });
}

// the open menu under a card: the team's statuses (board columns) or its members
function issueMenu(view, t, i) {
  const m = view.menu;
  const info = view.teams?.[i.team?.id];
  // clicks inside the menu never reach the card (which opens Linear)
  const box = v_flex().id(`ct-menu-${i.identifier}`).gap(1).mt(4).p(4).rounded(3).border(1).border_color(t.input).bg(t.background)
    .on_mouse_down("left", stop).on_click((_e, cx) => cx.stop_propagation());
  if (m.loading) return box.child(div().px(4).text_size(12).text_color(t.dim).child("Asking Linear…"));
  if (m.error || !info) return box.child(div().px(4).text_size(12).text_color(t.blocked).child(m.error ?? "Couldn't load the team."));
  const item = (id, dot, label, current, act) => h_flex().id(id).h(22).flex_none().px(6).gap(6).items_center().rounded(2).cursor_pointer()
    .when(current, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
    .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); if (!current) act(cx); })
    .when(Boolean(dot), (el) => el.child(div().size(8).flex_none().rounded(4).bg(dot)))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(label))
    .when(current, (el) => el.child(div().text_size(12).text_color(t.input).child("✓")));
  if (m.kind === "state") {
    return box.child(v_flex().id(`ct-sm-${i.identifier}`).max_h(220).overflow_y_scrollbar().children(info.states.map((s) =>
      item(`ct-s-${i.identifier}-${s.id}`, s.color, s.name, s.name === i.state?.name,
        (cx) => cx.spawn(async (cx) => { await updateIssue(view, cx, i, { stateId: s.id }, `moved to ${s.name}`); })))));
  }
  const q = view.memberFilter.value().trim().toLowerCase();
  const who = (x) => x.displayName || x.name;
  const cur = i.assignee ? who(i.assignee) : null;
  const people = info.members.filter((p) => !q || p.name.toLowerCase().includes(q) || (p.displayName ?? "").toLowerCase().includes(q))
    .sort((a, b) => (b.id === info.me) - (a.id === info.me));
  return box
    .child(h_flex().h(24).px(6).mb(2).items_center().rounded(3).border(1).border_color(t.border).bg(t.popover)
      .child(Input.new(view.memberFilter).flex_1().h_full().text_size(12).text_color(t.foreground)))
    .child(v_flex().id(`ct-am-${i.identifier}`).h(200).flex_none().overflow_y_scrollbar()
      .when(!q || "unassigned".includes(q), (el) => el.child(item(`ct-a-${i.identifier}-none`, null, "Unassigned", !cur,
        (cx) => cx.spawn(async (cx) => { await updateIssue(view, cx, i, { assigneeId: null }, "unassigned"); }))))
      .children(people.map((p) => item(`ct-a-${i.identifier}-${p.id}`, null, `${who(p)}${p.id === info.me ? " (me)" : ""}`, cur === who(p),
        (cx) => cx.spawn(async (cx) => { await updateIssue(view, cx, i, { assigneeId: p.id }, `assigned to ${who(p)}`); }))))
      .when(!people.length && q && !"unassigned".includes(q), (el) => el.child(div().px(6).text_size(12).text_color(t.dim).child("Nobody matches."))));
}

// ---------- the view's lifecycle ----------
export function contractsInit(view, cx) {
  view.input = InputState.new({ placeholder: "Paste a Linear URL: a view, project, team or My issues" });
  view.memberFilter = InputState.new({ placeholder: "filter people" });
  view.memberFilter.on("change", (_e, cx) => cx.notify());
  view.input.on("submit", (_e, cx) => useSource(view, cx, view.input.value()));
  view.key = undefined;          // undefined: not read yet · null: none saved · string: the key
  workflowInit(view);            // the Workflow view's filter box (made here: never while drawing)
  if (checking()) return;
  cx.spawn(async (cx) => { await ensureDataDir(); await refresh(view, cx, true); });
  cx.timer.every(REFRESH_MS, (cx) => { if (view.key) refresh(view, cx, false); });
}

function useSource(view, cx, url) {
  const src = parseSource(url);
  if (!src) { view.inputError = "That isn't a Linear view, project, team or My issues URL."; cx.notify(); return; }
  view.inputError = null; view.editing = false;
  setShared(SOURCE, String(url).trim());
  cx.spawn(async (cx) => { await refresh(view, cx, false); });
}

async function refresh(view, cx, rereadKey) {
  if (rereadKey || !view.key) view.key = await readKey().catch(() => null);
  const src = currentSource();
  if (!view.key || !src) { cx.notify(); return; }
  view.loading = true; cx.notify();
  try {
    const { name, issues } = await load(view.key, src);
    view.board = { name, issues, at: Date.now() };
    view.error = null; view.authError = null;
    const open = issues.filter((i) => !["completed", "canceled", "duplicate"].includes(i.state?.type)).length;
    const prev = shared(SUMMARY);
    if (prev?.open !== open || prev?.name !== name) setShared(SUMMARY, { open, name });
  } catch (e) {
    // a refused key is kept (it may be a blip, or need replacing): the panel says so and offers Connect again
    if (e?.auth) { view.authError = "Linear refused the saved key: it may have been revoked or expired. Connect again to replace it."; view.error = null; }
    else view.error = String(e?.message ?? e);
  }
  view.loading = false;
  cx.notify();
}

// the Workflow view: the workspace's teams, statuses and labels, fetched when it opens (again on ↻)
function openWorkflow(view, cx, again = false) {
  if (view.wsLoading || (view.ws && !again) || !view.key) return;
  view.wsLoading = true; view.wsError = null; cx.notify();
  cx.spawn(async (cx) => {
    try { view.ws = await loadWorkspace((q, v) => gql(view.key, q, v)); }
    catch (e) { view.wsError = String(e?.message ?? e); }
    view.wsLoading = false; cx.notify();
  });
}
// leaving it: fetch the board again if a choice changes what Linear sends (canceled tickets)
function leaveWorkflow(view, cx) {
  if (!view.reloadBoard) return;
  view.reloadBoard = false;
  cx.spawn(async (cx) => { await refresh(view, cx, false); });
}

// while the Connect tab is open, look for the saved key every few seconds (for up to three minutes)
function connect(view, cx) {
  const before = view.key ?? null;     // reconnecting: wait for a different key, not the refused one
  connectSecret("linear");             // on this PC, whatever space is showing
  let tries = 0;
  view.waitingForKey = true;
  const tick = (cx) => cx.spawn(async (cx) => {
    const key = await readKey().catch(() => null);
    if ((key && key !== before) || ++tries > 45) {
      view.waitingForKey = false;
      if (key && key !== before) { view.key = key; view.authError = null; await refresh(view, cx, false); }
      cx.notify(); return;
    }
    cx.timer.after(4000, tick);
  });
  cx.timer.after(4000, tick);
}

// ---------- drawing ----------
const byPriority = (a, b) => ((a.priority || 9) - (b.priority || 9)) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
const byRecent = (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt);

// The groups to draw, in order: [{ id, title, color, items, total, more, foldedByDefault }].
//   board  one group per workflow state (your board's columns, e.g. "Ready for QA"), ordered as Linear
//          orders them: by state type, then the state's position; same-named states of different teams merge.
//          Done columns start folded and show their latest 8.
//   stage  the four buckets: Taken, Turned in, Posted, Cleared
function groupsOf(issues, mode, t) {
  const p = prefs();
  const live = issues.filter((i) => visible(i, p));      // the person's hidden statuses and label filter (linearconfig.js)
  const latest = (all) => (p.doneLimit ? all.slice(0, p.doneLimit) : all);
  if (mode === "stage") {
    const color = { taken: t.working, turned: t.blocked, posted: t.muted, cleared: t.done };
    return STAGE_ORDER.map((id) => {
      const [, jrpg, plainTitle] = STAGES.find((s) => s[0] === id);
      const all = live.filter((i) => stageOf(i, p) === id).sort(id === "cleared" ? byRecent : byPriority);
      const items = id === "cleared" ? latest(all) : all;
      return { id: `stage-${id}`, title: tr(plainTitle), color: color[id], items, total: all.length, more: items.length < all.length, foldedByDefault: id === "cleared" };
    }).filter((g) => g.total);
  }
  // board: the workspace's own statuses as columns, same-named statuses of different teams merged
  const cols = new Map();
  for (const i of live) {
    const s = i.state ?? {};
    const key = String(s.name ?? "").toLowerCase() || "(none)";
    const c = cols.get(key) ?? { id: `board-${key}`, title: s.name || "No status", color: s.color || t.dim, type: s.type, position: s.position ?? 0, all: [] };
    c.all.push(i);
    cols.set(key, c);
  }
  return [...cols.values()]
    .sort((a, b) => (TYPE_ORDER[a.type] ?? 9) - (TYPE_ORDER[b.type] ?? 9) || a.position - b.position || a.title.localeCompare(b.title))
    .map((c) => {
      const done = c.type === "completed" || c.type === "canceled" || c.type === "duplicate";
      const all = c.all.sort(done ? byRecent : byPriority);
      const items = done ? latest(all) : all;
      // backlog and done columns start folded so the working columns lead; a click opens either
      return { id: c.id, title: c.title, color: c.color, items, total: all.length, more: items.length < all.length, foldedByDefault: done || c.type === "backlog" };
    });
}

const ago = (iso) => {
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  return m < 60 ? `${Math.max(m, 0)}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
};
function openUrl(url) {
  const p = win()?.platform;
  exec(p === "macos" ? "open" : p === "linux" ? "xdg-open" : "explorer", [url]).catch(() => {});
}

// the agents on a ticket
function takers(issue, hs, ps) {
  const id = issue.identifier.replace(/[^A-Za-z0-9-]/g, "");
  const re = new RegExp(`(^|[^A-Za-z0-9])${id}(?![0-9])`, "i");
  return hs.filter((h) => {
    const br = ps.find((p) => p.pane === h.pane)?.branch ?? "";
    return (issue.branchName && br === issue.branchName) || re.test(br) || re.test(h.quest ?? "") || re.test(h.a.tab_name ?? "");
  });
}

// a status or assignee on a card that opens its menu (click again to close)
const picker = (view, t, i, kind, kids, tip) => h_flex().id(`ct-${kind}-${i.identifier}`).flex_none().min_w(0).gap(5).items_center()
  .px(3).rounded(2).cursor_pointer().border(1)
  .border_color(view.menu?.id === i.identifier && view.menu.kind === kind ? t.input : "#00000000")
  .hover((s) => s.bg(t.hover).border_color(t.border)).tooltip(tip)
  .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); if (i.id && i.team?.id) openMenu(view, cx, i, kind); })
  .children(kids);

function contractCard(view, t, i, hs, ps) {
  const [letter, word, rankColor] = RANK[i.priority] ?? RANK[0];
  // the priority's name (a theme may shorten it, e.g. "Urgent" → "S"); none shows nothing
  const rank = i.priority ? tr(word) : null;
  void letter;
  const who = takers(i, hs, ps);
  const labels = i.labels?.nodes ?? [];
  const saving = view.saving === i.identifier;
  const body = v_flex().gap(3)
    .child(h_flex().gap(6).items_center()
      .when(Boolean(rank), (el) => el.child(div().min_w(16).h(16).px(rank && rank.length > 1 ? 3 : 0).flex_none().rounded(2).border(1).border_color(rankColor)
        .flex().items_center().justify_center().text_size(12).text_color(rankColor).child(rank)))
      .child(div().flex_none().text_size(12).text_color(t.dim).child(i.identifier))
      .child(picker(view, t, i, "state", [
        div().size(7).flex_none().rounded(4).bg(i.state?.color || t.dim),
        div().min_w(0).truncate().text_size(12).text_color(t.muted).child(saving ? "Saving…" : i.state?.name ?? ""),
        div().flex_none().text_size(12).text_color(t.dim).child("▾"),
      ], "Change the status (your board's columns)"))
      .child(div().flex_1())
      .child(div().flex_none().text_size(12).text_color(t.dim).child(ago(i.updatedAt))))
    .child(h_flex().gap(6).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(i.title))
      // Accept (accept.js): start an agent on it, or copy its brief, as the person set it up
      .when(acceptConfig().mode !== "off" && stageOf(i) !== "cleared", (el) => el.child(
        div().id(`ct-accept-${i.identifier}`).flex_none().h(20).px(6).flex().items_center().rounded(3).cursor_pointer()
          .border(1).border_color(t.input).bg(t.selected).text_size(12).text_color(t.foreground).hover((st) => st.bg(t.hover))
          .tooltip(!acceptConfig().ready ? "Accept: set up how tickets start (first time only)"
            : acceptConfig().mode === "copy" ? `Copy ${i.identifier}'s brief to the clipboard`
            : `${tr("Start {agent} on {id}", { agent: acceptConfig().agent?.name ?? "an agent", id: i.identifier })}\nRight-click: choose the space and permissions (e.g. YOLO) for this one`)
          .on_mouse_down("left", stop)
          // right-click: the picker with Permissions, even when a remembered space would start it at once
          .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); if (acceptConfig().mode === "agent") acceptChoose(i); })
          .on_click((_e, cx) => { cx.stop_propagation(); acceptContract(i, cx); })
          .child(acceptConfig().mode === "copy" ? "Copy" : "Accept"))))
    .child(h_flex().gap(4).items_center()
      .child(picker(view, t, i, "assignee", [
        div().min_w(0).truncate().text_size(12).text_color(t.dim).child(i.assignee?.displayName || i.assignee?.name || "Unassigned"),
        div().flex_none().text_size(12).text_color(t.dim).child("▾"),
      ], "Change the assignee"))
      .children(labels.slice(0, 3).map((l) => div().flex_none().px(3).rounded(2).border(1).border_color(l.color || t.border)
        .text_size(12).text_color(t.muted).child(l.name)))
      .when(Boolean(i.dueDate), (el) => el.child(div().flex_none().text_size(12).text_color(t.blocked).child(`due ${i.dueDate}`))))
    .when(who.length > 0, (el) => el.child(h_flex().gap(6).items_center().pt(2)
      .child(div().text_size(12).text_color(t.dim).child(tr("Agent")))
      .children(who.map((h) => h_flex().id(`ct-h-${i.identifier}-${h.address}`).gap(4).items_center().px(3).rounded(3).cursor_pointer()
        .hover((st) => st.bg(t.hover)).tooltip(`${h.name} the ${h.role.name} · ${STATE[h.state].label}`)
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => { cx.stop_propagation(); h.state === "blocked" ? openCommand(h.address) : h.pane ? run("pane.focus", { pane: h.pane }) : run("agent.focus", { terminal: h.address }); })
        .child(crest(t, h, 20)).child(div().text_size(12).text_color(t.foreground).child(h.name)).child(pip(t, h.state, `ct-p-${i.identifier}-${h.address}`))))))
    .when(view.menu?.id === i.identifier, (el) => el.child(issueMenu(view, t, i)));
  return div().id(`contract-${i.identifier}`).cursor_pointer()
    .tooltip(`${i.identifier} · ${i.priority ? `priority ${["", "urgent", "high", "medium", "low"][i.priority]}` : "no priority"}${i.project ? ` · ${i.project.name}` : ""}\nClick: open in Linear · Right-click: copy ${i.identifier}`)
    .on_mouse_down("left", stop)
    .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(i.identifier); notify({ title: `Copied ${i.identifier}`, level: "info", timeout: 1500 }); })
    .on_click(() => (demoOn() ? notify({ title: `${i.identifier} is a sample ticket`, body: "With Linear connected, a click opens the ticket in Linear.", level: "info", timeout: 2500 }) : openUrl(i.url)))
    .child(frame(t, `cf-${i.identifier}`, body, { hot: who.some((h) => h.state === "blocked"), pad: 7 }));
}

const button = (t, id, label, tip, act, gold = false) => div().id(id).px(8).h(24).flex().items_center().rounded(3).cursor_pointer()
  .border(2).border_color(gold ? t.input : t.border).bg(gold ? t.selected : t.popover).text_size(12).text_color(gold ? t.foreground : t.muted)
  .hover((s) => s.bg(t.hover)).tooltip(tip).on_mouse_down("left", stop).on_click(act).child(label);

function note(t, lines, extra) {
  return frame(t, "ct-note", v_flex().gap(6)
    .children(lines.map((l, k) => div().text_size(12).text_color(k === 0 ? t.foreground : t.muted).child(l)))
    .when(Boolean(extra), (el) => el.child(extra)), { pad: 10 });
}

// demo mode on or off: start over with the samples, or with the saved key and URL
function switchDemo(view, cx, on) {
  setDemo(on);
  view.board = null; view.ws = null; view.teams = null; view.error = null; view.authError = null; view.editing = false; view.settings = false;
  cx.spawn(async (cx) => { await refresh(view, cx, true); });
}

export function contractsPanel(view, t) {
  const src = currentSource();
  const demo = demoOn();
  const header = h_flex().h(36).px(10).gap(6).flex_none().items_center()
    .child(div().flex_none().text_size(12).text_color(t.input).child(tr("LINEAR")))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(view.board?.name ?? ""))
    .when(Boolean(view.key && src), (el) => el
      .child(iconButton(t, "ct-refresh", "mods/crewdesk/icons/refresh.svg", view.loading ? "Refreshing…" : "Refresh now",
        (_e, cx) => cx.spawn(async (cx) => { await refresh(view, cx, false); })))
      .child(button(t, "ct-group", shared(GROUPING) === "stage" ? "Stage" : "Board",
        shared(GROUPING) === "stage" ? "Grouped in four stages: Taken, Turned in, Posted, Cleared. Click: group by your board's columns"
          : "Grouped by your board's columns (Linear statuses). Click: group in four stages",
        () => setShared(GROUPING, shared(GROUPING) === "stage" ? "board" : "stage")))
      .child(demo
        ? button(t, "ct-demo-leave", "Leave demo", "Back to your own Linear tickets (connect Linear first if you haven't)", (_e, cx) => switchDemo(view, cx, false))
        : button(t, "ct-source", "Source", "Show a different Linear view, project or team", (_e, cx) => { view.editing = !view.editing; view.settings = false; cx.notify(); }))
      .child(button(t, "ct-workflow", labelFilterOn() ? "Workflow •" : "Workflow",
        "Your statuses' stages, label filters and board options, read from your Linear workspace",
        (_e, cx) => { view.settings = !view.settings; view.editing = false; if (view.settings) openWorkflow(view, cx); else leaveWorkflow(view, cx); cx.notify(); }, Boolean(view.settings)))
      .child(button(t, "ct-accept-setup", "⚙", "Accept: which agent, where, checkout and first message", () => openSetup(null))))
    .child(iconButton(t, "ct-close", "mods/pane/close.svg", "Close", () => run("layout.hide", { id: "panel" })));
  const shell = (content) => v_flex().size_full().bg(t.chrome).child(header)
    .child(v_flex().id("ct-list").flex_1().min_h(0).gap(8).px(10).pb(10).overflow_y_scrollbar().child(content));

  if (view.key === undefined) return shell(div().px(4).py(8).text_size(12).text_color(t.dim).child(tr("Loading…")));

  if (!view.key || view.authError) {
    const windows = secretsSupported();
    return shell(note(t, [
      view.authError ? "The saved Linear key stopped working." : "Connect Linear to see its tickets here as contracts.",
      view.authError ?? "Connect opens a tab on this PC that asks for a Linear personal API key, checks it, and saves it encrypted for your Windows account (DPAPI). One key here covers spaces on every machine: Crewdesk only sends it to api.linear.app, from this PC.",
      ...(view.error ? [view.error] : []),
      ...(view.waitingForKey ? ["Waiting for the key… finish in the Connect Linear tab."] : []),
    ], windows
      ? h_flex().gap(6).flex_wrap().child(button(t, "ct-connect", view.authError ? "Connect again" : "Connect Linear", "Open the Connect Linear tab on this PC", (_e, cx) => connect(view, cx), true))
          .child(button(t, "ct-recheck", "I've connected", "Look for the saved key again", (_e, cx) => cx.spawn(async (cx) => { await refresh(view, cx, true); })))
          .child(button(t, "ct-demo", "Try with sample tickets", "Demo mode: sample tickets instead of Linear. Nothing is sent anywhere and no saved key is used", (_e, cx) => switchDemo(view, cx, true)))
      : h_flex().gap(6).items_center().flex_wrap()
          .child(div().text_size(12).text_color(t.dim).child("The encrypted key store is Windows-only for now."))
          .child(button(t, "ct-demo", "Try with sample tickets", "Demo mode: sample tickets instead of Linear. Nothing is sent anywhere", (_e, cx) => switchDemo(view, cx, true)))));
  }

  const sourceForm = note(t, [
    src ? "Show a different Linear page" : "Which tickets should this board show?",
    "Paste a Linear URL and press Enter: a custom view (…/view/…), a project (…/project/…), a team (…/team/<KEY>/active, /backlog or /all) or My issues (…/my-issues).",
  ], v_flex().gap(4)
    .child(h_flex().h(28).px(6).items_center().rounded(3).border(2).border_color(t.input).bg(t.background)
      .child(Input.new(view.input).flex_1().h_full().text_size(12).text_color(t.foreground)))
    .when(Boolean(view.inputError), (el) => el.child(div().text_size(12).text_color(t.ansi1).child(view.inputError)))
    .child(h_flex().gap(6)
      .child(button(t, "ct-use", "Use this", "Show this page's tickets", (_e, cx) => useSource(view, cx, view.input.value()), true))
      // two steps: the first click asks, the second deletes
      .child(button(t, "ct-forget", view.confirmForget ? "Yes, delete the key" : "Disconnect",
        view.confirmForget ? "Deletes the saved Linear key from this PC. Tickets stop loading until you connect again." : "Delete the saved Linear key from this PC (asks first)",
        (_e, cx) => {
          if (!view.confirmForget) { view.confirmForget = true; cx.notify(); return; }
          cx.spawn(async (cx) => {
            await forgetSecret("linear");
            view.confirmForget = false; view.key = null; view.board = null; setShared(SUMMARY, null); cx.notify();
          });
        }, Boolean(view.confirmForget)))
      .when(Boolean(view.confirmForget), (el) => el.child(button(t, "ct-forget-no", "Keep it", "Don't delete the key",
        (_e, cx) => { view.confirmForget = false; cx.notify(); })))));

  if (!src || view.editing) return shell(sourceForm);

  if (view.settings) {
    const issuesNow = view.board?.issues ?? [];
    return shell(workflowPanel(view, t, {
      boardTeams: [...new Set(issuesNow.map((i) => i.team?.id).filter(Boolean))],
      boardLabels: [...new Set(issuesNow.flatMap((i) => (i.labels?.nodes ?? []).map((l) => l.id)))],
      onReload: (cx) => openWorkflow(view, cx, true),
      onDone: (cx) => { view.settings = false; leaveWorkflow(view, cx); cx.notify(); },
    }));
  }

  const list = v_flex().gap(8);
  if (view.error) list.child(note(t, [tr("Couldn't load the tickets."), view.error]));
  const issues = view.board?.issues ?? [];
  if (!view.board && !view.error) list.child(div().px(4).py(8).text_size(12).text_color(t.dim).child(tr("Loading tickets…")));
  const hs = crew();
  const ps = panes();
  const folds = shared(FOLDED) ?? {};
  // Stage view with nothing marked "Turned in": say where review statuses are set (names are never guessed)
  if (shared(GROUPING) === "stage" && view.board && !Object.values(prefs().stages).includes("turned"))
    list.child(div().px(4).text_size(12).text_color(t.dim).child(tr("No status is marked In review yet: open Workflow to mark your review or QA statuses.")));
  for (const g of groupsOf(issues, shared(GROUPING) === "stage" ? "stage" : "board", t)) {
    const folded = folds[g.id] ?? g.foldedByDefault;
    list.child(h_flex().id(`ct-g-${g.id}`).gap(6).items_center().pt(2).cursor_pointer()
      .tooltip(folded ? "Click: show these contracts" : "Click: fold this group")
      .on_mouse_down("left", stop)
      .on_click(() => setShared(FOLDED, { ...folds, [g.id]: !folded }))
      .child(div().text_size(12).text_color(t.dim).child(folded ? "▸" : "▾"))
      .child(div().size(8).flex_none().rounded(4).bg(g.color))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(g.title.toUpperCase()))
      .child(div().flex_none().text_size(12).text_color(t.dim).child(g.more ? `${g.items.length} of ${g.total}` : String(g.items.length))));
    if (!folded) list.children(g.items.map((i) => contractCard(view, t, i, hs, ps)));
  }
  if (view.board && !issues.some((i) => visible(i))) list.child(div().px(4).py(8).text_size(12).text_color(t.dim).child(
    issues.length ? tr("Every ticket here is hidden by your Workflow settings.") : tr("No tickets here.")));
  if (view.board) list.child(div().px(4).text_size(12).text_color(t.dim)
    .child(`${view.loading ? "Refreshing…" : `Updated ${ago(new Date(view.board.at).toISOString())} ago`} · every 5 minutes`));
  return shell(list);
}
