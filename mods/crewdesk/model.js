// The agent model: the one place Herdr's agent states are interpreted. Everything comes from Herdr's live data
// (agents(), terminals(), spaces()); nothing is simulated.
//
//   Herdr status   → state
//   idle           → idle
//   working        → working   (its own activity line is `skill`)
//   blocked        → blocked   (needs the person: a permission or a question; `ask` says which)
//   done           → done      (finished while nobody looked; Herdr turns it idle once seen)
//   error (core)   → error     (only in terminals(): agents() doesn't carry it)
//
// An agent's name: the theme's (theme.js agents), else its pane's name, else its program ("Claude Code").
import { agents, terminals, spaces } from "herdr";
import { tr, agentInfo } from "./theme.js";

export const RANK = { blocked: 5, error: 4, done: 3, working: 2, idle: 1 };

// label: what the person reads (a theme may reword it); status: Herdr's word; color: a theme() key
const entry = (text, status, color) => ({ get label() { return tr(text); }, status, color });
export const STATE = {
  idle: entry("Idle", "idle", "idle"),
  working: entry("Working", "working", "working"),
  blocked: entry("Needs you", "blocked", "blocked"),
  done: entry("Done", "done", "done"),
  error: entry("Error", "error", "ansi1"),
};
export const stateOf = (word) => (STATE[word] ? word : "idle");
export const stateColor = (th, s) => th[STATE[s]?.color] ?? th.dim;

// A terminal's raw word and report. terminals() gives `status` as a word and the report in `report`;
// accept the `hc get --json` shape ({status: {state, msg}}) too.
function rawOf(x) {
  if (!x) return { word: null, msg: null, kind: null, at: null };
  const rep = x.report && typeof x.report === "object" ? x.report : (x.status && typeof x.status === "object" ? x.status : null);
  const word = typeof x.status === "string" ? x.status : rep?.state ?? null;
  const msg = typeof rep?.msg === "string" && rep.msg.trim() ? rep.msg.trim() : null;
  const kind = typeof rep?.kind === "string" ? rep.kind : null;
  return { word, msg, kind, at: typeof x.status_ms === "number" ? x.status_ms : null };
}

// The terminal title, minus spinner glyphs and anything that only repeats the program or the folder.
export function questTitle(title, a) {
  const same = [a?.program?.name, a?.app, a?.program?.key, a?.space_name].filter(Boolean).map((v) => v.toLowerCase());
  const s = String(title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, "").trim();
  if (!s || s === a?.address || same.includes(s.toLowerCase())) return "";
  if (/^[~/]|^[A-Za-z]:\\/.test(s)) return "";
  return s;
}

const machineOf = (address) => (address.includes("/") ? address.split("/")[0] : null);

// Every agent, plus its live sub-agents (`kids`). Order: Herdr's model order.
// Fields: a (Herdr's agent), address, pane, name, role {name, color}, avatar, state, skill, ask, quest, turn,
// since, idleSince, machine, kids, urgency.
export function crew() {
  const list = agents();
  const all = terminals();
  const raw = new Map(all.map((x) => [x.address, x]));
  const tabs = new Map(spaces().flatMap((s) => s.tabs.map((tb) => [tb.id, tb])));
  const listed = new Map(list.map((a) => [a.address, a]));

  const kidsOf = (addr) => all.filter((k) => k.parent === addr && k.state === "live").map((k) => {
    const r = rawOf(k);
    // a listed (kept) sub-agent keeps Herdr's status; a pane-less one reports to its parent, so its done is idle
    const word = listed.get(k.address)?.status ?? (r.word === "done" ? "idle" : r.word);
    const state = stateOf(r.word === "error" ? "error" : word);
    return { address: k.address, parent: addr, name: k.name || k.template || k.program?.name || k.address, state,
      listed: listed.has(k.address), skill: state === "working" || state === "blocked" ? r.msg : null, ask: r.kind,
      since: r.at, quest: questTitle(k.title, null), machine: machineOf(k.address) };
  });

  return list.map((a) => {
    const x = raw.get(a.address);
    const r = rawOf(x);
    const state = r.word === "error" ? "error" : stateOf(a.status);
    const tab = tabs.get(a.tab);
    const kids = kidsOf(a.address);
    const info = agentInfo(a.address);
    const program = a.program?.name ?? a.app ?? "Agent";
    const since = state === "working" ? (tab?.working_since ?? r.at) : state === "idle" ? null : (r.at ?? tab?.changed_at ?? null);
    return {
      a,
      address: a.address,
      pane: a.pane,
      name: info?.name || a.pane_name || program,
      role: { name: info?.subtitle ?? (a.pane_name ? program : ""), color: info?.color ?? "#8b95a7" },
      avatar: info?.avatar ?? null,
      avatarSmall: info?.avatarSmall ?? null,
      state,
      skill: state === "working" || state === "blocked" ? r.msg : null,
      ask: r.kind,
      idleSince: state === "idle" ? (r.at ?? tab?.changed_at ?? null) : null,
      quest: questTitle(x?.title ?? a.title, a),
      turn: typeof x?.turn === "number" ? x.turn : null,
      since,
      machine: machineOf(a.address),
      kids,
      urgency: Math.max(RANK[state], ...kids.map((k) => (k.state === "done" ? 1 : RANK[k.state] ?? 0))),
    };
  });
}
// the older name, so moved code reads the same
export const heroes = crew;

export function ago(ms) {
  if (ms == null) return "";
  const s = Math.max(0, Date.now() - ms);
  const m = Math.floor(s / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d`;
}

// A tab's default name ("1", "tb2") reads as its first agent's program instead.
export function tabName(c, ps) {
  if (c.named || !/^(tb)?\d+$/.test(c.name)) return c.name;
  const program = ps.find((p) => p.tab === c.id && p.program?.agent)?.program ?? ps.find((p) => p.tab === c.id)?.program;
  return program?.name ?? "Terminal";
}
