// How a Herdr theme dresses Crewdesk without touching its code: one entry per layout in shared state.
//
//   setShared("crewdesk.themes", { ...shared("crewdesk.themes"), "<layout name>": {
//     words:  { "Needs you": "Awaiting command", "Start {id} in…": "Send a hero to {id}", … },   // any visible text
//     look:   { card: "plain" | "framed", animate: false | true },
//     agents: { "<terminal address>": { name, subtitle, color, avatar, avatarSmall } },       // avatar: an image path
//     notes:  [{ title, body, tag }],                                                          // pinned under Tabs › All
//   } })
//
// Crewdesk reads the entry for the layout being shown (shared "layout"), so two layouts can dress it differently and
// a layout with no entry gets Crewdesk's own plain words, plain cards and no motion. Nothing here is required.
//   tr("Start {id} in…", { id })   the theme's word for that text, else the text, with {vars} filled
import { shared } from "herdr";

export const THEMES_KEY = "crewdesk.themes";
const entry = () => (shared(THEMES_KEY) ?? {})[shared("layout")] ?? {};

export function tr(text, vars) {
  const s = (entry().words ?? {})[text] ?? text;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m)) : s;
}
// a theme's text for a named slot that has no visible default text (alert templates), else the fallback
export function word(key, fallback, vars) {
  const s = (entry().words ?? {})[key] ?? fallback;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m)) : s;
}
export const look = () => ({ card: "plain", animate: false, ...(entry().look ?? {}) });
// notes a theme pins under the Tabs board's "All" view: [{ title, body }]
export const notes = () => entry().notes ?? [];
export const agentInfo = (address) => (entry().agents ?? {})[address] ?? null;
// does this layout's theme reword things? (alerts use the theme's lines only then)
export const themed = () => Object.keys(entry().words ?? {}).length > 0;

// A colour per machine (remote sessions wear it on their ⇄ badge), stable by name
const MACHINE_COLORS = ["#5fd4e0", "#c792ea", "#ff9b6b", "#7ddc8a", "#f2a6d4", "#ffe08a"];
export const machineColor = (name) => MACHINE_COLORS[[...String(name)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % MACHINE_COLORS.length];
