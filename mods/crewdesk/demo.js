// Demo mode: Crewdesk with sample tickets, so it can be tried (or shown) before connecting anything.
//
// On while shared "crewdesk.demo" is true: the board's "Try with sample tickets" turns it on, its "Leave demo" off.
// While it's on, Crewdesk is sealed off from the outside:
//   · secrets.js hands out no saved key and saves or deletes none: nothing is read from %LOCALAPPDATA%\Crewdesk,
//     so no Discord alert is posted, no DeepSeek balance read and nothing is sent to Linear;
//   · the board reads and changes the sample tickets below instead of Linear (demoGql answers its queries);
//     status and assignee changes stay in memory for this session.
// Agents, usage limits and everything else are the real ones from this computer.
import { shared, setShared } from "herdr";

export const DEMO = "crewdesk.demo";
export const DEMO_KEY = "crewdesk-demo";             // stands in for a Linear key while demo mode is on
export const demoOn = () => shared(DEMO) === true;
export const setDemo = (on) => setShared(DEMO, on ? true : null);

const TEAM = { id: "demo-team", key: "DEMO", name: "Demo" };
const STATES = [
  { id: "s-backlog", name: "Backlog", type: "backlog", color: "#bec2c8", position: 0 },
  { id: "s-todo", name: "Todo", type: "unstarted", color: "#e2e2e2", position: 1 },
  { id: "s-progress", name: "In Progress", type: "started", color: "#f2c94c", position: 2 },
  { id: "s-review", name: "In Review", type: "started", color: "#5e6ad2", position: 3 },
  { id: "s-done", name: "Done", type: "completed", color: "#5e6ad2", position: 4 },
  { id: "s-canceled", name: "Canceled", type: "canceled", color: "#95a2b3", position: 5 },
];
const LABELS = [
  { id: "l-bug", name: "Bug", color: "#eb5757" },
  { id: "l-feature", name: "Feature", color: "#bb87fc" },
  { id: "l-docs", name: "Docs", color: "#4ea7fc" },
  { id: "l-perf", name: "Performance", color: "#f2994a" },
];
const PEOPLE = [
  { id: "u-me", name: "You", displayName: "you" },
  { id: "u-ada", name: "Ada Park", displayName: "ada" },
  { id: "u-sam", name: "Sam Ortiz", displayName: "sam" },
  { id: "u-noor", name: "Noor Haddad", displayName: "noor" },
];

// [number, title, state, priority (1 urgent … 4 low, 0 none), assignee, labels, updated minutes ago, due in days]
const ROWS = [
  [12, "Fix login redirect loop after session expiry", "s-progress", 1, "u-me", ["l-bug"], 4],
  [14, "Add dark mode to the settings page", "s-progress", 3, "u-me", ["l-feature"], 22],
  [9, "Cache product images on the CDN", "s-review", 2, "u-ada", ["l-perf"], 55],
  [17, "Show order history on the account page", "s-review", 3, "u-me", ["l-feature"], 130],
  [18, "Checkout total ignores discount codes", "s-todo", 1, null, ["l-bug"], 15, 2],
  [21, "Write the API rate-limit guide", "s-todo", 4, "u-noor", ["l-docs"], 300],
  [22, "Search results flicker while typing", "s-todo", 2, null, ["l-bug"], 410],
  [23, "Export invoices as CSV", "s-backlog", 3, "u-sam", ["l-feature"], 1500],
  [24, "Lazy-load the reviews widget", "s-backlog", 4, null, ["l-perf"], 2900],
  [7, "Password reset email has a broken link", "s-done", 1, "u-me", ["l-bug"], 90],
  [5, "Onboarding checklist for new teams", "s-done", 3, "u-ada", ["l-feature"], 1440],
  [3, "README: local setup with Docker", "s-done", 4, "u-noor", ["l-docs"], 4320],
];

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
let issues = null;                                   // made once per session; changes stay in memory
function sample() {
  if (issues) return issues;
  const now = Date.now();
  issues = ROWS.map(([n, title, state, priority, who, labels, mins, dueDays]) => ({
    id: `demo-${n}`, identifier: `DEMO-${n}`, title, priority,
    url: `https://linear.app/demo/issue/DEMO-${n}`,
    branchName: `demo-${n}-${slug(title)}`,
    updatedAt: new Date(now - mins * 60000).toISOString(),
    dueDate: dueDays ? new Date(now + dueDays * 86400000).toISOString().slice(0, 10) : null,
    description: "",
    team: TEAM,
    state: STATES.find((s) => s.id === state),
    assignee: PEOPLE.find((p) => p.id === who) ?? null,
    labels: { nodes: LABELS.filter((l) => labels.includes(l.id)) },
    project: { name: "Storefront" },
  }));
  return issues;
}

export const demoBoard = () => ({ name: "Sample tickets (demo)", issues: sample() });

// Answers the board's other Linear queries (a team's statuses and people, a change, the workspace) from the samples
export async function demoGql(query, variables) {
  if (/issueUpdate/.test(query)) {
    const issue = sample().find((i) => i.id === variables.id);
    if (!issue) throw new Error("That sample ticket isn't there.");
    const input = variables.input ?? {};
    if (input.stateId) issue.state = STATES.find((s) => s.id === input.stateId) ?? issue.state;
    if ("assigneeId" in input) issue.assignee = PEOPLE.find((p) => p.id === input.assigneeId) ?? null;
    issue.updatedAt = new Date().toISOString();
    return { issueUpdate: { success: true, issue: { updatedAt: issue.updatedAt, state: issue.state, assignee: issue.assignee } } };
  }
  if (/team\(id:/.test(query)) {
    return { viewer: { id: "u-me" }, team: { states: { nodes: STATES }, members: { nodes: PEOPLE.map((p) => ({ ...p, active: true })) } } };
  }
  if (/teams\(first:/.test(query)) {
    return { teams: { nodes: [{ ...TEAM, states: { nodes: STATES } }] }, issueLabels: { nodes: LABELS.map((l) => ({ ...l, team: { id: TEAM.id, key: TEAM.key } })) } };
  }
  return demoBoard();
}
