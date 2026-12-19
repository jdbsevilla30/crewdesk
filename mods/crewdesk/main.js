// Crewdesk: agent and ticket tooling for any Herdr layout. One mod, every feature a separate part picked by props:
//
//   panels (put a block in a layout: { "mod": "crewdesk", "props": { "part": "<name>" } })
//     board     Linear tickets: sources, your workflow's columns or stages, status/assignee changes, Accept   board.js
//     needs     agents that need you, alert sounds, Discord webhook alerts with mentions                    needs.js
//     usage     AI usage: a row per service found (Claude, Codex limits; DeepSeek balance), on every machine  usage.js
//               (click it: the "usage-setup" dialog, usagesetup.js)
//     tabs      agents by tab, with empty-tab cleanup                                                       tabs.js
//   dialogs (openOverlay({ mod: "crewdesk", kind, props: { part, … } }))
//     command        an agent that needs you: why, its screen, Respond/Peek/Zoom/Pin/Later    props { address }
//     accept-setup / accept-pick / accept-wt / accept-folder    starting work on a ticket             accept*.js, folders.js
//     newspace       a new space on this computer or an SSH machine (popup)
//     setup          first-time setup: detect what you have, pick features, confirm, install       setup.js
//   no props (keys.json "ctrl-shift-a": "mod.open:crewdesk"): the command window for the next agent that needs you
//
// Background duties (the Needs-you watcher: open the panel, post to Discord; moving settings saved by Wayfarer) run in
// exactly one copy: the panels elect a leader through shared "crewdesk.engine". So a layout needs at least one Crewdesk
// panel for alerts to fire; the small "usage" strip is enough. Themes dress Crewdesk through theme.js, never its code.
import { View, div } from "gpui-kit";
import { props, theme, shared, setShared, checking, appHome, readTextFile, writeTextFile, closeOverlay } from "herdr";
import { contractsInit, contractsPanel } from "./board.js";
import { needsInit, needsPanel, watchNeeds } from "./needs.js";
import { usageInit, usageBars } from "./usage.js";
import { usageSetupInit, usageSetupWindow } from "./usagesetup.js";
import { questLog } from "./tabs.js";
import { commandInit, commandWindow } from "./command.js";
import { setupInit, setupWindow, pickInit, pickWindow, launchIn, permissionRow, acceptConfig } from "./accept.js";
import { acceptWtInit, acceptWtWindow } from "./acceptwt.js";
import { acceptFolderInit, acceptFolderWindow } from "./folders.js";
import { newSpaceMenu } from "./newspace.js";
import { adoptLegacyKeys } from "./secrets.js";
import { featuresInit, featuresWindow, openSetup, needsFirstSetup, markSetupSeen } from "./setup.js";
import { crew } from "./model.js";

const PANELS = new Set(["board", "needs", "usage", "tabs"]);
const ENGINE = "crewdesk.engine";          // { id, at }: the copy doing background duties
const STALE_MS = 75000;

// settings Wayfarer saved before Crewdesk existed → Crewdesk's names (copied only where Crewdesk has none)
const LEGACY = {
  "wayfarer.accept": "crewdesk.accept", "wayfarer.accept.repo": "crewdesk.accept.repo", "wayfarer.accept.wtroot": "crewdesk.accept.wtroot",
  "wayfarer.contracts.source": "crewdesk.linear.source", "wayfarer.contracts.group": "crewdesk.linear.group",
  "wayfarer.contracts.folded": "crewdesk.linear.folded", "wayfarer.contracts.prefs": "crewdesk.linear.prefs",
  "wayfarer.needs": "crewdesk.alerts",
  "wayfarer.quests.filter": "crewdesk.tabs.filter", "wayfarer.quests.sort": "crewdesk.tabs.sort", "wayfarer.quests.hidden": "crewdesk.tabs.hidden",
};
async function adoptLegacy() {
  for (const [from, to] of Object.entries(LEGACY)) if (shared(to) === undefined && shared(from) !== undefined) setShared(to, shared(from));
  await adoptLegacyKeys();
  // alert sounds that pointed at Wayfarer's copies of these files
  try {
    const file = `${appHome()}/settings.json`;
    const raw = await readTextFile(file);
    if (raw && raw.includes("mods/wayfarer/sounds/")) {
      const obj = JSON.parse(raw);
      for (const k of ["blocked", "done"]) if (typeof obj.sounds?.[k] === "string") obj.sounds[k] = obj.sounds[k].replace("mods/wayfarer/sounds/", "mods/crewdesk/sounds/");
      await writeTextFile(file, `${JSON.stringify(obj, null, 2)}\n`, raw);
    }
  } catch { /* leave settings as they are */ }
}

const partOf = () => props()?.part ?? (props()?.address ? "command" : "next");

export default class Crewdesk extends View {
  init(_props, cx) {
    let part = partOf();
    // the first mod.open:crewdesk (the installers, Ctrl+Shift+A) with nothing set up and nobody waiting: setup instead
    if (part === "next" && !checking() && needsFirstSetup() && !crew().flatMap((h) => [h, ...h.kids]).some((h) => h.state === "blocked")) {
      part = "first-run";
      markSetupSeen();
      const self = props()?.overlay;
      cx.spawn(async () => { if (self) closeOverlay(self); openSetup(); });
    }
    this.part = part;
    if (part === "board") contractsInit(this, cx);
    else if (part === "needs") needsInit(this, cx);
    else if (part === "usage") usageInit(this, cx);
    else if (part === "usage-setup") usageSetupInit(this);
    else if (part === "command" || part === "next") commandInit(this, cx);
    else if (part === "accept-setup") setupInit(this, cx);
    else if (part === "accept-pick") pickInit(this);
    else if (part === "accept-wt") acceptWtInit(this, cx);
    else if (part === "accept-folder") acceptFolderInit(this, cx);
    else if (part === "setup") featuresInit(this, cx);

    // the engine: panels take turns being the one copy that does background duties
    if (PANELS.has(part) && !checking()) {
      this.engineId = `${part}-${Math.random().toString(36).slice(2, 10)}`;
      const claim = () => {
        const e = shared(ENGINE);
        if (!e || e.id === this.engineId || Date.now() - (e.at ?? 0) > STALE_MS) setShared(ENGINE, { id: this.engineId, at: Date.now() });
      };
      claim();
      cx.timer.every(30000, () => claim());
      cx.spawn(async () => { await adoptLegacy(); });
    }
  }

  get leader() { return Boolean(this.engineId) && shared(ENGINE)?.id === this.engineId; }

  async close(_cx) {
    if (this.leader) setShared(ENGINE, null);
  }

  render(_cx) {
    const t = theme();
    if (this.leader) watchNeeds(this);
    switch (this.part) {
      case "board": return contractsPanel(this, t);
      case "needs": return needsPanel(this, t);
      case "usage": return div().id("cd-usage-root").size_full().p(6).bg(t.chrome).child(usageBars(this, t));
      case "usage-setup": return usageSetupWindow(this, t);
      case "tabs": return questLog(this, t);
      case "command": case "next": return commandWindow(this, t);
      case "accept-setup": return setupWindow(this, t);
      case "accept-pick": return pickWindow(this, t);
      case "accept-wt": return acceptWtWindow(this, t);
      case "accept-folder": return acceptFolderWindow(this, t, launchIn, permissionRow, acceptConfig().permission);
      case "newspace": return newSpaceMenu(this, t);
      case "setup": return featuresWindow(this, t);
      default: return div();
    }
  }
}
