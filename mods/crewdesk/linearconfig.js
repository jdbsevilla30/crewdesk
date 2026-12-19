// How the Linear board reads a workspace: nothing about any one workspace is written in the code.
// Teams, their workflow statuses and the labels come from the Linear API (loadWorkspace); what they mean on the board
// is the person's choice, saved in shared "crewdesk.linear.prefs":
//   stages       { [state id]: "posted" | "taken" | "turned" | "cleared" | "hidden" }  each status's stage
//   labels       { [label id]: "hide" | "only" }  hide tickets with it · show only tickets with one of the "only" ones
//   showCanceled  fetch and show canceled / duplicate tickets too (default off)
//   doneLimit    how many of the latest done tickets a done group lists (default 8; 0 = all)
// A status with no choice gets its stage from Linear's own status type, which every workspace has:
//   triage, backlog, unstarted → Posted · started → Taken · completed → Cleared · canceled, duplicate → hidden
//   (shown under Cleared when showCanceled is on) · a type Linear adds later, or none → Posted.
// "Turned in" (in review, QA, verification…) is a started status the person marks as such; names aren't guessed.
// Statuses, labels or teams that disappear from Linear are simply ignored; their saved choices do no harm.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { shared, setShared, checking } from "herdr";
import { frame, stop } from "./ui.js";
import { tr } from "./theme.js";

const PREFS = "crewdesk.linear.prefs";
const DEFAULTS = { stages: {}, labels: {}, showCanceled: false, doneLimit: 8 };
export const prefs = () => ({ ...DEFAULTS, ...(shared(PREFS) ?? {}) });
const save = (patch) => setShared(PREFS, { ...prefs(), ...patch });

// [id, JRPG title, plain title, what it means]
export const STAGES = [
  ["posted", "POSTED", "TO DO", "not started yet"],
  ["taken", "TAKEN", "IN PROGRESS", "being worked on"],
  ["turned", "TURNED IN", "IN REVIEW", "waiting on review, QA or sign-off"],
  ["cleared", "CLEARED", "DONE", "finished"],
  ["hidden", "HIDDEN", "HIDDEN", "left off the board"],
];
export const TYPE_ORDER = { triage: 0, backlog: 1, unstarted: 2, started: 3, completed: 4, canceled: 5, duplicate: 6 };

export function defaultStage(type, p = prefs()) {
  if (type === "started") return "taken";
  if (type === "completed") return "cleared";
  if (type === "canceled" || type === "duplicate") return p.showCanceled ? "cleared" : "hidden";
  return "posted";     // triage, backlog, unstarted, anything new, or no status
}
export const stageOfState = (state, p = prefs()) => (state?.id && p.stages[state.id]) || defaultStage(state?.type, p);
export const stageOf = (issue, p = prefs()) => stageOfState(issue.state, p);

// on the board at all: not in a hidden stage, and passing the label filter
export function visible(issue, p = prefs()) {
  if (stageOf(issue, p) === "hidden") return false;
  const ids = (issue.labels?.nodes ?? []).map((l) => l.id);
  if (ids.some((id) => p.labels[id] === "hide")) return false;
  const only = Object.keys(p.labels).filter((id) => p.labels[id] === "only");
  return !only.length || ids.some((id) => only.includes(id));
}
export const labelFilterOn = (p = prefs()) => Object.keys(p.labels).length > 0;

// ---------- the workspace, from Linear ----------
// teams with their statuses in board order, and the labels (team ones carry their team). gql(query, vars) → data.
export async function loadWorkspace(gql) {
  const d = await gql(`{ teams(first: 100) { nodes { id key name states { nodes { id name type color position } } } }
    issueLabels(first: 250) { nodes { id name color team { id key } } } }`, {});
  const teams = (d?.teams?.nodes ?? []).map((tm) => ({
    ...tm,
    states: (tm.states?.nodes ?? []).slice().sort((a, b) => (TYPE_ORDER[a.type] ?? 9) - (TYPE_ORDER[b.type] ?? 9) || (a.position ?? 0) - (b.position ?? 0)),
  })).sort((a, b) => a.name.localeCompare(b.name));
  const labels = (d?.issueLabels?.nodes ?? []).slice().sort((a, b) => a.name.localeCompare(b.name));
  return { teams, labels, at: Date.now() };
}

// ---------- the settings view (inside the Linear board) ----------
// call from the board's init: an InputState can't be made while drawing (Herdr refuses, and the view stops rendering)
export function workflowInit(view) {
  if (view.labelFilter) return;
  view.labelFilter = InputState.new({ placeholder: "filter labels" });
  view.labelFilter.on("change", (_e, cx) => cx.notify());
}

const chip = (t, id, label, on, act, tip, color) => div().id(id).h(22).px(6).flex_none().flex().items_center().gap(4).rounded(3).cursor_pointer()
  .border(1).border_color(on ? t.input : t.border).bg(on ? t.selected : t.popover).text_size(12).text_color(on ? t.foreground : t.muted)
  .hover((s) => s.bg(t.hover)).when(Boolean(tip), (el) => el.tooltip(tip)).on_mouse_down("left", stop).on_click(act)
  .when(Boolean(color), (el) => el.child(div().size(7).rounded(4).bg(color))).child(label);

// view.ws: the loaded workspace (or null), view.wsError, view.wsLoading; onReload(cx) fetches it again;
// boardTeams: team ids on the current board (listed first, open); onDone(cx) leaves the view
export function workflowPanel(view, t, { boardTeams = [], boardLabels = [], onReload, onDone }) {
  const p = prefs();
  const stageTitle = (id) => { const s = STAGES.find((x) => x[0] === id); return tr(s[2]); };
  const head = h_flex().gap(6).items_center()
    .child(div().flex_1().text_size(12).text_color(t.foreground).child(tr("Workflow and filters")))
    .child(chip(t, "wf-reload", view.wsLoading ? "Loading…" : "↻ Reload from Linear", false, (_e, cx) => onReload(cx), "Fetch teams, statuses and labels again"))
    .child(chip(t, "wf-done", "Done", true, (_e, cx) => onDone(cx)));
  const body = v_flex().gap(10).child(head);

  if (view.wsError) body.child(div().text_size(12).text_color(t.blocked)
    .child(`Couldn't load your workspace from Linear: ${view.wsError}. Until it loads, statuses use Linear's built-in types (to do, started, done).`));
  if (!view.ws && !view.wsError) body.child(div().text_size(12).text_color(t.dim).child("Asking Linear for your teams, statuses and labels…"));

  // statuses → stages, team by team (the board's own teams first and open)
  if (view.ws) {
    body.child(div().text_size(12).text_color(t.input).child("Statuses"))
      .child(div().text_size(12).text_color(t.dim).child(
        "Each of your statuses goes in a stage for the Stage view, or is hidden. Unset ones follow Linear's status type: to do → Posted, started → Taken, done → Cleared, canceled → hidden. Mark review or QA statuses as Turned in."));
    const teams = [...view.ws.teams].sort((a, b) => (boardTeams.includes(b.id) - boardTeams.includes(a.id)) || a.name.localeCompare(b.name));
    if (!teams.length) body.child(div().text_size(12).text_color(t.dim).child("This key sees no teams."));
    view.wfOpen ??= Object.fromEntries(boardTeams.map((id) => [id, true]));
    for (const tm of teams) {
      const open = Boolean(view.wfOpen[tm.id]);
      body.child(h_flex().id(`wf-team-${tm.id}`).gap(6).items_center().cursor_pointer().on_mouse_down("left", stop)
        .on_click((_e, cx) => { view.wfOpen[tm.id] = !open; cx.notify(); })
        .child(div().text_size(12).text_color(t.dim).child(open ? "▾" : "▸"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(`${tm.name} (${tm.key})`))
        .child(div().text_size(12).text_color(t.dim).child(boardTeams.includes(tm.id) ? "on this board" : `${tm.states.length} statuses`)));
      if (!open) continue;
      if (!tm.states.length) body.child(div().pl(16).text_size(12).text_color(t.dim).child("No statuses."));
      for (const st of tm.states) {
        const cur = stageOfState(st, p), set = Boolean(p.stages[st.id]);
        const editing = view.wfEdit === st.id;
        body.child(v_flex().gap(3).pl(16)
          .child(h_flex().gap(6).items_center()
            .child(div().size(8).flex_none().rounded(4).bg(st.color || t.dim))
            .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(st.name))
            .child(div().flex_none().text_size(12).text_color(t.dim).child(st.type))
            .child(chip(t, `wf-st-${st.id}`, `${stageTitle(cur)}${set ? "" : " (auto)"} ▾`, editing,
              (_e, cx) => { view.wfEdit = editing ? null : st.id; cx.notify(); }, "Choose this status's stage")))
          .when(editing, (el) => el.child(h_flex().flex_wrap().gap(4).pl(14)
            .children(STAGES.map(([id, , , what]) => chip(t, `wf-o-${st.id}-${id}`, stageTitle(id), cur === id && set,
              (_e, cx) => { save({ stages: { ...prefs().stages, [st.id]: id } }); view.wfEdit = null; cx.notify(); }, what)))
            .child(chip(t, `wf-o-${st.id}-auto`, "Auto", !set, (_e, cx) => {
              const next = { ...prefs().stages }; delete next[st.id]; save({ stages: next }); view.wfEdit = null; cx.notify();
            }, `Follow the status type (${stageTitle(defaultStage(st.type, p))})`)))));
      }
    }
  }

  // labels: hide or only
  if (view.ws) {
    const q = (view.labelFilter?.value() ?? "").trim().toLowerCase();
    const onBoard = new Set(boardLabels);
    const list = view.ws.labels.filter((l) => !q || l.name.toLowerCase().includes(q))
      .sort((a, b) => (onBoard.has(b.id) - onBoard.has(a.id)) || (Boolean(p.labels[b.id]) - Boolean(p.labels[a.id])) || a.name.localeCompare(b.name));
    body.child(div().pt(4).text_size(12).text_color(t.input).child("Labels"))
      .child(div().text_size(12).text_color(t.dim).child("Click a label to cycle: shown → Hide (tickets with it are left out) → Only (just tickets with an Only label)."))
      .when(Boolean(view.labelFilter), (el) => el.child(h_flex().h(24).px(6).items_center().rounded(3).border(1).border_color(t.border).bg(t.background)
        .child(Input.new(view.labelFilter).flex_1().h_full().text_size(12).text_color(t.foreground))))
      .child(h_flex().flex_wrap().gap(4)
        .children(list.slice(0, 80).map((l) => {
          const mode = p.labels[l.id];
          const next = mode === undefined ? "hide" : mode === "hide" ? "only" : undefined;
          return chip(t, `wf-l-${l.id}`, `${mode === "hide" ? "⊘ " : mode === "only" ? "✓ " : ""}${l.name}${l.team ? ` · ${l.team.key}` : ""}`, Boolean(mode),
            (_e, cx) => { const nx = { ...prefs().labels }; if (next) nx[l.id] = next; else delete nx[l.id]; save({ labels: nx }); cx.notify(); },
            mode === "hide" ? "Hidden: click for Only" : mode === "only" ? "Only: click to show normally" : "Shown: click to hide", l.color);
        }))
        .when(!list.length, (el) => el.child(div().text_size(12).text_color(t.dim).child(view.ws.labels.length ? "No label matches." : "This workspace has no labels.")))
        .when(list.length > 80, (el) => el.child(div().text_size(12).text_color(t.dim).child(`+${list.length - 80} more: filter to find them`))));
  }

  // preferences
  body.child(div().pt(4).text_size(12).text_color(t.input).child("Board"))
    .child(h_flex().flex_wrap().gap(4).items_center()
      .child(chip(t, "wf-canceled", `${p.showCanceled ? "☑" : "☐"} Show canceled and duplicate`, p.showCanceled,
        (_e, cx) => { save({ showCanceled: !p.showCanceled }); view.reloadBoard = true; cx.notify(); }, "Fetch them too; they go under Cleared unless you give their statuses another stage")))
    .child(h_flex().flex_wrap().gap(4).items_center()
      .child(div().text_size(12).text_color(t.muted).child("Done groups list the latest"))
      .children([8, 20, 50, 0].map((n) => chip(t, `wf-done-${n}`, n ? String(n) : "all", p.doneLimit === n, (_e, cx) => { save({ doneLimit: n }); cx.notify(); }))))
    .child(h_flex().pt(2).child(chip(t, "wf-reset", "Reset all to defaults", false,
      (_e, cx) => { setShared(PREFS, { ...DEFAULTS }); view.reloadBoard = true; cx.notify(); }, "Forget every status, label and board choice above")));

  return frame(t, "wf-f", body, { pad: 10 });
}
