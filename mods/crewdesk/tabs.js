// Agents by tab (part "tabs"): every tab with its agents, from Herdr's own data.
//   status     the most urgent state of its agents (needs you > error > done > working > idle)
//   agents     each with its session title (what it says it's working on)
//   sub-agents and their states
//   time       how long it has been working (Herdr's working_since), or since it last changed
// A tab with no agent is listed last as "???" with what's really in it underneath.
//   Dismiss    hides it from this list only (nothing closes); it comes back by itself once an agent starts there
//   Close tab  really closes the tab and ends its terminals, after a second click to confirm
//   Close N spaces without agents (in the EMPTY header): closes every space none of whose tabs has an agent, after a confirm
// Sort (cycles): Urgent · Recent · A–Z · Space. Filter: Active · All. Under All, a theme's pinned notes (theme.js notes).
// Click a tab: show it · click an agent: go there (one that needs you opens the command window).
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, run, shared, setShared } from "herdr";
import { crew, tabName, ago, STATE, RANK } from "./model.js";
import { frame, crest, pip, iconButton, stop } from "./ui.js";
import { openCommand } from "./command.js";
import { tr, notes } from "./theme.js";

const FILTER = "crewdesk.tabs.filter";   // "active" | "all"
const SORT = "crewdesk.tabs.sort";       // see SORTS
const HIDDEN = "crewdesk.tabs.hidden";   // tab ids dismissed while empty
const SORTS = [
  { id: "urgent", label: "Urgent", tip: "Most urgent first: awaiting orders, failed, complete, in progress, idle" },
  { id: "recent", label: "Recent", tip: "Most recently changed first" },
  { id: "name", label: "A–Z", get tip() { return tr("By title"); } },
  { id: "town", get label() { return tr("Space"); }, tip: "In the order of your spaces and tabs" },
];
// a tab's status word (a theme may reword it) and colour
const TAB_WORDS = {
  blocked: ["Needs you", "blocked"], error: ["Error", "ansi1"], done: ["Done", "done"], working: ["Working", "working"], idle: ["Idle", "idle"],
};
const questStatus = (state) => { const q = TAB_WORDS[state] ?? TAB_WORDS.idle; return [tr(q[0]), q[1]]; };

const go = (h) => (h.state === "blocked" ? openCommand(h.address)
  : h.pane ? run("pane.focus", { pane: h.pane }) : run("agent.focus", { terminal: h.address }));
const show = (s, tab) => { run("space.select", { id: s.id }); run("tab.select", { id: tab.id }); };

// one quest's facts, used for sorting and drawing
function questOf(s, si, tab, mine, ps) {
  const all = mine.flatMap((h) => [h, ...h.kids]);
  const state = all.length ? all.reduce((b, h) => (RANK[h.state] > RANK[b] ? h.state : b), "idle") : null;
  const title = !mine.length ? "???" : tab.named ? tab.name : (mine.find((h) => h.quest)?.quest || tabName(tab, ps));
  return { s, si, tab, mine, state, title, empty: mine.length === 0, urgency: state ? RANK[state] : 0,
    changed: tab.changed_at ?? tab.working_since ?? 0, what: tabName(tab, ps) };
}

function questCard(t, q) {
  const { s, tab, mine, state, title } = q;
  const [label, color] = questStatus(state);
  const since = state === "working" ? tab.working_since : tab.changed_at;
  const objectives = mine.flatMap((h) => h.kids.map((k) => ({ k, h })));

  const agentLine = (h) => h_flex().id(`q-h-${h.address}`).gap(8).items_center().px(4).py(2).rounded(3).cursor_pointer()
    .hover((st) => st.bg(t.hover)).on_mouse_down("left", stop).on_click(() => go(h))
    .tooltip(`${STATE[h.state].label}${h.skill ? ` · ${h.skill}` : ""}`)
    .child(crest(t, h, 20))
    .child(v_flex().flex_1().min_w(0)
      .child(h_flex().gap(6).items_center()
        .child(div().text_size(12).text_color(t.foreground).child(h.name))
        .child(div().text_size(12).text_color(h.role.color).child(h.role.name))
        .child(pip(t, h.state, `q-pip-${h.address}`)))
      .when(Boolean(h.skill || (h.quest && h.quest !== title)), (el) => el.child(div().min_w(0).truncate().text_size(12).text_color(t.dim)
        .child(h.skill ? `» ${h.skill}` : h.quest))));

  const objLine = ({ k }) => h_flex().id(`q-o-${k.address}`).gap(6).items_center().pl(32).pr(4).h(20).rounded(3).cursor_pointer()
    .hover((st) => st.bg(t.hover)).on_mouse_down("left", stop)
    .on_click(() => (k.state === "blocked" ? openCommand(k.address) : run("terminal.peek", { terminal: k.address })))
    .child(div().text_size(12).text_color(k.state === "done" ? t.done : t.dim).child(k.state === "done" ? "☑" : "☐"))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(k.name))
    .child(div().flex_none().text_size(12).text_color(t[STATE[k.state].color] ?? t.dim).child(STATE[k.state].label));

  const body = v_flex().gap(4)
    .child(h_flex().gap(8).items_center()
      .child(div().text_size(12).text_color(t.input).child("§"))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(title))
      .child(div().flex_none().text_size(12).text_color(t[color] ?? t.dim).child(label)))
    .child(h_flex().gap(6).items_center()
      .child(div().text_size(12).text_color(t.dim).child(`${s.name}${s.machine ? ` · ${s.machine}` : ""}`))
      .child(div().flex_1())
      .when(since != null && state !== "idle", (el) => el.child(div().text_size(12).text_color(t.dim).child(ago(since)))))
    .children(mine.map(agentLine))
    .when(objectives.length > 0, (el) => el
      .child(div().pl(32).text_size(12).text_color(t.dim).child(`${tr("Sub-agents done")} ${objectives.filter((o) => o.k.state === "done").length}/${objectives.length}`))
      .children(objectives.map(objLine)));

  return div().id(`quest-${tab.id}`).cursor_pointer().on_mouse_down("left", stop).on_click(() => show(s, tab))
    .child(frame(t, `qf-${tab.id}`, body, { hot: state === "blocked" || (tab.active && s.active), pad: 8 }));
}

// an empty quest: "???", what's really in the tab, Dismiss and a two-step Close tab
function emptyCard(t, view, q, hidden) {
  const { s, tab, what } = q;
  const confirming = view.confirmClose === tab.id;
  const small = (id, label, color, tip, act) => div().id(id).px(6).h(20).flex().items_center().rounded(3).cursor_pointer()
    .border(1).border_color(color).text_size(12).text_color(color).hover((st) => st.bg(t.hover)).tooltip(tip)
    .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); act(); cx.notify(); }).child(label);

  const actions = confirming
    ? h_flex().gap(6).items_center()
        .child(div().flex_1().text_size(12).text_color(t.ansi1).child("Close this tab and end its terminals?"))
        .child(small(`q-yes-${tab.id}`, "Close", t.ansi1, "Closes the tab; anything running in it stops",
          () => { view.confirmClose = null; run("tab.close", { id: tab.id }); }))
        .child(small(`q-no-${tab.id}`, "Keep", t.muted, "Never mind", () => { view.confirmClose = null; }))
    : h_flex().gap(6).items_center()
        .child(div().flex_1())
        .when(!hidden.includes(tab.id), (el) => el.child(small(`q-dis-${tab.id}`, "Dismiss", t.muted,
          tr("Hide it from this list; nothing closes. It comes back if an agent starts there."),
          () => setShared(HIDDEN, [...hidden, tab.id]))))
        .when(hidden.includes(tab.id), (el) => el.child(small(`q-undis-${tab.id}`, "Restore", t.muted, tr("Show it in this list again"),
          () => setShared(HIDDEN, hidden.filter((x) => x !== tab.id)))))
        .child(small(`q-close-${tab.id}`, "Close tab", t.dim, "Close the tab itself (asks first)", () => { view.confirmClose = tab.id; }));

  const body = v_flex().gap(4)
    .child(h_flex().gap(8).items_center()
      .child(div().text_size(12).text_color(t.dim).child("§"))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child("???"))
      .child(div().flex_none().text_size(12).text_color(t.dim).child(tr("No agent"))))
    .child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child(`${what} · ${s.name}${s.machine ? ` · ${s.machine}` : ""}`))
    .child(actions);

  return div().id(`quest-${tab.id}`).cursor_pointer().opacity(hidden.includes(tab.id) ? 0.5 : 0.8)
    .tooltip("A tab with no agent in it. Click to show it.")
    .on_mouse_down("left", stop).on_click(() => show(s, tab))
    .child(frame(t, `qf-${tab.id}`, body, { hot: confirming, pad: 8 }));
}

export function questLog(view, t) {
  const hs = crew();
  const ps = panes();
  const sp = spaces();
  const filter = shared(FILTER) === "all" ? "all" : "active";
  const sort = SORTS.find((x) => x.id === shared(SORT)) ?? SORTS[0];
  const tabIds = new Set(sp.flatMap((s) => s.tabs.map((tb) => tb.id)));
  const savedHidden = Array.isArray(shared(HIDDEN)) ? shared(HIDDEN) : [];
  const hidden = savedHidden.filter((id) => tabIds.has(id));
  if (hidden.length !== savedHidden.length) setShared(HIDDEN, hidden);   // forget closed tabs

  const all = sp.flatMap((s, si) => s.tabs.map((tab) => questOf(s, si, tab, hs.filter((h) => h.a.tab === tab.id), ps)));
  const live = all.filter((q) => !q.empty && (filter === "all" || q.state !== "idle" || q.mine.some((h) => h.kids.some((k) => k.state !== "idle"))));
  const empties = filter === "all" ? all.filter((q) => q.empty) : [];
  const shownEmpties = empties.filter((q) => view.showHidden || !hidden.includes(q.tab.id));
  const nHidden = empties.length - empties.filter((q) => !hidden.includes(q.tab.id)).length;

  const cmp = {
    urgent: (p, q) => q.urgency - p.urgency || q.changed - p.changed,
    recent: (p, q) => q.changed - p.changed,
    name: (p, q) => p.title.localeCompare(q.title, undefined, { sensitivity: "base" }),
    town: (p, q) => p.si - q.si || p.tab.index - q.tab.index,
  }[sort.id];
  live.sort(cmp);
  shownEmpties.sort(sort.id === "name" ? (p, q) => p.what.localeCompare(q.what) : cmp);

  const pill = (id, label, on, tip, act) => div().id(id).px(8).h(22).flex().items_center().rounded(3).cursor_pointer()
    .border(2).border_color(on ? t.input : t.border).bg(on ? t.selected : t.popover)
    .text_size(12).text_color(on ? t.foreground : t.muted).tooltip(tip)
    .on_mouse_down("left", stop).on_click(act).child(label);
  const nextSort = SORTS[(SORTS.indexOf(sort) + 1) % SORTS.length];

  const list = v_flex().id("quest-list").flex_1().min_h(0).gap(8).px(10).pb(10).overflow_y_scrollbar()
    .children(live.map((q) => questCard(t, q)))
    .when(live.length === 0 && !shownEmpties.length, (el) => el.child(div().px(4).py(8).text_size(12).text_color(t.dim)
      .child(filter === "active" ? tr("No agents working.") : tr("No tabs yet."))));

  if (filter === "all" && empties.length) {
    const visible = empties.filter((q) => !hidden.includes(q.tab.id));
    // spaces with no agent in any of their tabs (hidden or not)
    const emptySpaces = sp.filter((s) => s.tabs.every((tb) => !hs.some((h) => h.a.tab === tb.id)));
    if (!emptySpaces.length) view.confirmSpaces = false;
    const headBtn = (id, label, color, tip, act) => div().id(id).px(6).h(20).flex().items_center().rounded(3).cursor_pointer()
      .border(1).border_color(color).text_size(12).text_color(color === t.border ? t.muted : color).hover((st) => st.bg(t.hover))
      .tooltip(tip).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); act(); cx.notify(); }).child(label);
    const n = emptySpaces.length;
    const spaceWord = `${n} ${n === 1 ? tr("space") : tr("spaces")}`;
    list.child(h_flex().gap(6).items_center().pt(4)
      .child(div().flex_1().text_size(12).text_color(t.dim).child(`EMPTY  ${empties.length}`))
      .when(visible.length > 0 && !view.confirmSpaces, (el) => el.child(headBtn("q-dismiss-all", "Dismiss all empty", t.border,
        "Hide every empty tab from this list; nothing closes",
        () => setShared(HIDDEN, [...hidden, ...visible.map((q) => q.tab.id)]))))
      .when(n > 0 && !view.confirmSpaces, (el) => el.child(headBtn("q-close-spaces", `Close ${spaceWord} without agents`, t.dim,
        `${tr("Close every space with no agent in any of its tabs")} (${emptySpaces.map((s) => s.name).join(", ")}). Asks first.`,
        () => { view.confirmSpaces = true; }))));
    if (view.confirmSpaces && n > 0) {
      list.child(h_flex().gap(6).items_center()
        .child(div().flex_1().min_w(0).text_size(12).text_color(t.ansi1)
          .child(`Close ${spaceWord} (${emptySpaces.map((s) => s.name).join(", ")}) and end their terminals?`))
        .child(headBtn("q-spaces-yes", "Close", t.ansi1, "Closes those spaces; anything running in them stops",
          () => { view.confirmSpaces = false; emptySpaces.forEach((s) => run("space.close", { id: s.id })); }))
        .child(headBtn("q-spaces-no", "Keep", t.muted, "Never mind", () => { view.confirmSpaces = false; })));
    }
    list.children(shownEmpties.map((q) => emptyCard(t, view, q, hidden)));
    if (nHidden > 0) {
      list.child(div().id("q-show-hidden").px(4).text_size(12).text_color(t.dim).cursor_pointer().hover((st) => st.text_color(t.foreground))
        .on_mouse_down("left", stop).on_click((_e, cx) => { view.showHidden = !view.showHidden; cx.notify(); })
        .child(view.showHidden ? `Hide ${nHidden} dismissed` : `${nHidden} dismissed · show`));
    }
  }

  // a theme's pinned notes (theme.js notes: [{ title, body, tag }]): under "All" only, dimmed, nobody's job
  if (filter === "all") {
    notes().forEach((n, k) => list.child(div().id(`note-${k}`).opacity(0.7)
      .child(frame(t, `note-f-${k}`, v_flex().gap(2)
        .child(h_flex().gap(8).items_center()
          .child(div().text_size(12).text_color(t.accent).child("§"))
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(String(n.title ?? "")))
          .when(Boolean(n.tag), (el) => el.child(div().flex_none().text_size(12).text_color(t.dim).child(String(n.tag)))))
        .when(Boolean(n.body), (el) => el.child(div().pl(16).text_size(12).text_color(t.muted).child(String(n.body)))), { pad: 8 }))));
  }

  return v_flex().size_full().bg(t.chrome)
    .child(h_flex().h(36).px(10).gap(6).flex_none().items_center()
      .child(div().text_size(12).text_color(t.input).child(tr("AGENTS BY TAB")))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(tr("live")))
      .child(pill("q-sort", `↕ ${sort.label}`, false, `Sorted: ${sort.tip}. Click for ${nextSort.label}.`, () => setShared(SORT, nextSort.id)))
      .child(pill("qfilter-active", "Active", filter === "active", "Quests with something going on", () => setShared(FILTER, "active")))
      .child(pill("qfilter-all", "All", filter === "all", "Every tab, empty ones last", () => setShared(FILTER, "all")))
      .child(iconButton(t, "q-close", "mods/pane/close.svg", "Close", () => run("layout.hide", { id: "panel" }))))
    .child(list);
}
