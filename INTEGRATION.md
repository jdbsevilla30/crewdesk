# Integrating Crewdesk into a Herdr theme

This guide is for developers and AI agents adding Crewdesk's features to an existing Herdr layout or theme.

## Rules for anyone integrating (developers and AI agents)

These rules come first and apply to every integration. If you are an AI agent, follow them literally.

0. **On a first-time setup, follow [First-time setup](#first-time-setup-install-only-what-you-want)**: detect what is
   already there, then let the person pick features. Rules 1–8 apply throughout.
1. **Audit the target before changing anything.** Read the target theme's layout files, mods, `keys.json` and its
   own docs (RECIPE.md, README). List its existing features.
2. **Classify each Crewdesk feature** against what the target already has:
   - **Missing**: the target has nothing like it.
   - **Partial**: the target has part of it (for example a ticket list without status changes).
   - **Equivalent or better**: the target already does it, possibly in a way that suits it better.
3. **Present the features to the user and ask which ones to adopt** before making changes. Show the classification
   from step 2. Adopt nothing by default.
4. **Never overwrite, replace or duplicate an existing implementation automatically.** The target may have an
   equivalent or superior one.
5. **Where functionality overlaps, evaluate both and recommend one of:**
   - **Retain**: keep the target's; don't adopt Crewdesk's.
   - **Extend**: keep the target's UI and feed it from Crewdesk's data or dialogs.
   - **Merge**: combine the best of both, with a written plan.
   - **Replace**: swap in Crewdesk's, only when it is clearly better for this user.
   Say why, with concrete differences (behaviour, settings, data kept, what the user would lose).
6. **Get the user's approval before modifying any overlapping implementation.**
7. **Respect the target's architecture, conventions, styling and configuration.** Place Crewdesk's panels where the
   target's own panels live, use its block ids and spacing, dress Crewdesk through the theme hook below rather than
   editing Crewdesk, and keep the target's keys unless the user agrees to a change.
8. After integrating, run `herdr-app check` on every mod you touched and on Crewdesk, try the layout live, and tell
   the user exactly what changed and how to undo it.

## First-time setup: install only what you want

Crewdesk installs as one mod folder, but nothing in it runs until you place it: a feature with no panel or dialog
in the layout uses no network, no keys and no background time. Each feature's outside dependencies (a Linear key,
a Discord webhook, Node.js, Git, Claude Code's status line) are needed only by that feature and are never installed or
changed unless the person picks it. So a first-time setup is a choice of features, not an all-or-nothing install.

### Step 1: detect what is already there

Before offering anything, check this machine (and, for Usage and worktrees, each SSH machine the person uses). Read
only; change nothing in this step.

| Check | How | What it means |
|---|---|---|
| Crewdesk already placed | `layouts/*.json` (not `layouts/.state/`) containing `"mod": "crewdesk"` | Already set up: offer only what's missing |
| Another ticket board | other mods' code or docs mentioning `api.linear.app`, Linear, Jira, GitHub issues | **Board** overlaps |
| Herdr's `worktree` mod, or a theme's own "start on ticket" | `mods/worktree`, layout blocks or keys using it | **Accept → worktree** overlaps |
| Another attention / alert panel | mods listing agents in the `blocked` state, Discord or webhook code, Herdr `settings.json` `sounds` | **Needs you** overlaps; two alerting panels mean doubled alerts |
| Another agent list | the theme's own agents/party/tabs panel | **Agents by tab** and **Command window** overlap |
| A usage or limits widget | mods reading `usage.json`, `rate_limits`, `~/.codex/sessions` | **Usage** overlaps |
| A Claude Code status line | `statusLine` in `~/.claude/settings.json` | Usage's **Set up** won't replace it (it reports `HAS_OTHER`); ask before combining |
| Ctrl+Shift+A (or the key you'd suggest) | `keys.json`, every section | Already bound: propose a free key instead, never rebind silently |
| Wayfarer | `mods/wayfarer` | Crewdesk was extracted from it: most features overlap one for one |
| Tools | `git --version`, `node --version`, `claude`, `codex` on PATH; `~/.codex/sessions` | Worktrees need Git; Claude usage needs Node.js; rows for missing services stay hidden |
| Credential store | Windows or not | Linear, Discord and DeepSeek keys can be saved on Windows only for now |

### Step 2: show the person one table and let them pick

One row per Crewdesk feature: what it needs, what you found, and its status (**Missing**, **Partial**,
**Equivalent or better**, **Conflict**) with a recommendation from rule 5 (Retain / Extend / Merge / Replace).
Pre-select nothing. Example:

| Feature | Needs | Found | Status | Recommend |
|---|---|---|---|---|
| Linear board + Accept | Linear key; Git for worktrees | Git 2.47; no other board | Missing | Adopt |
| Needs you | Discord webhook (optional) | Wayfarer's party list alerts on waits | Equivalent | Retain Wayfarer's, or Replace (one, not both) |
| Usage | Node.js for Claude; nothing for Codex | Node 22; status line set by another tool | Partial | Adopt Codex/DeepSeek rows; leave the status line alone |
| Command window key | a free key | Ctrl+Shift+A → `wayfarer.attention` | Conflict | Keep yours; offer Ctrl+Shift+N |

### Step 3: add only what was picked

- Place only the chosen panels; register only the chosen keys. Skip a feature's dependency when the feature is skipped.
- Install outside software (Node.js, Git) or change `~/.claude/settings.json` only when the person asks, after saying
  what will change.
- Never run two implementations of the same alerting feature at once (doubled sounds and Discord posts).
- Afterwards, list what was added, what was left alone because the person already had it, and how to undo each.

Features picked later need no reinstall: placing a panel is enough.

### The setup window (no agent needed)

People without an agent get the same three steps from Crewdesk's own `setup` dialog (`setup.js`): it opens after a
fresh install, on the first `mod.open:crewdesk` while nothing is placed and nobody is waiting, and from the usage
settings (**Choose features…**). It detects (read-only), shows a card per feature with its status and nothing
ticked, and its **Install selected** button lists every change before **Yes, install**. Panels join a panel stack
already beside the tab area, else a new column beside it; Herdr's read-only layouts (`main`, `terminals`, `win98`)
get a copy, `<name>-crewdesk`, with a Switch button at the end. The key goes into `keys.json`'s `global` only if free
(Ctrl+Shift+A, else the first free of Ctrl+Shift+Y/J/U/I); a `keys.json` that isn't plain JSON is left alone. The
choice is kept in shared `crewdesk.setup`. An agent doing a setup can open it for the person instead of editing files:
`openOverlay({ mod: "crewdesk", kind: "dialog", width: 640, height: 660, props: { part: "setup" } })`.

## How Crewdesk fits a theme

Herdr mods can't import each other's code (each mod is sealed to its folder). Crewdesk therefore offers four
integration points, from lightest to deepest. Each feature can be adopted on its own.

### 1. Place panels (no code)

Add blocks to the layout: `{ "mod": "crewdesk", "props": { "part": "board" | "needs" | "usage" | "tabs" } }`.
They draw with the theme's colours (`theme()`), so they fit without changes. Use the target's own containers: if it
has a right-hand panel stack, add Crewdesk's parts as children of that stack, with ids that match its toolbar.

At least one Crewdesk panel must be in the layout for background duties (Needs-you alerts, Discord). The `needs`
panel brings itself on screen by walking the layout tree to wherever it sits (selecting it in stacks and showing
hidden ancestors), so any layout structure works.

### 2. Open dialogs from the theme's own UI

From any mod, `openOverlay({ mod: "crewdesk", ... })`:

| part | kind | size | props | what it is |
|---|---|---|---|---|
| `command` | dialog, `frame: "none"` | 500×340 | `{ address }` | an agent that needs you |
| (none) | via `mod.open:crewdesk` | 500×340 (mod.json) | — | the next agent that needs you |
| `newspace` | popup | 280×260 | — | new space on a machine |
| `setup` | dialog | 640×660 | — | first-time setup: detect, pick features, confirm, install |
| `accept-setup` | dialog | 560×620 | `{ issue? }` | Accept's setup |
| `accept-pick` | dialog | 420×560 | `{ issue, permission? }` | choose a space and permissions |
| `accept-wt` | dialog | 580×640 | `{ issue, space? \| machine?, permission? }` | start in a new worktree |
| `accept-folder` | dialog | 520×480 | `{ issue, machine, permission? }` | start in a folder on a machine |

An `issue` is `{ identifier, title, url, description, branchName, team: { key, name } | null }`.

A theme with its own agent list keeps its own ordering for "next agent that needs you": it finds the address itself
and opens `command` with it. Wayfarer does this from its party list.

### 3. Read Crewdesk's data (shared state)

Read-only for themes unless noted. Keys are stable within a major version.

| key | value |
|---|---|
| `crewdesk.linear.summary` | `{ open, name }`: open tickets on the board and the board's name (for a badge) |
| `crewdesk.engine` | `{ id, at }`: which copy runs background duties (internal) |
| `crewdesk.linear.source` / `.group` / `.folded` / `.prefs` | the board's source URL, grouping, folds, workflow choices |
| `crewdesk.accept` / `.accept.repo` / `.accept.wtroot` | Accept's settings and per-machine memory |
| `crewdesk.alerts` | Needs-you settings (auto-show, ping, mentions, reason, custom sounds) |
| `crewdesk.tabs.filter` / `.sort` / `.hidden` | the Tabs panel's view |
| `crewdesk.setup` | `{ at, picked, layout }`: the setup window's last run (its absence opens setup on the first `mod.open`) |
| `crewdesk.themes` | **written by themes**: see below |

Usage readings, from every connected machine, are in `crewdesk.usage.readings`:
`{ machines: { "<machine>" ("" = this PC): { claude, codex, codexPresent, hasClaude, hasNode, os, at } | { error }, … }, deepseek, at }`
(`claude`: `{ five_hour: { used, resets_at }, seven_day: {…}, at }`; `codex`: `{ primary, secondary: { used, minutes, resets_at }, at }`;
`deepseek`: `{ connected, balance, currency, available, error, at }`). `crewdesk.usage` holds the person's choices
(`hidden`, `budget`). A theme that wants its own usage widget reads those, or embeds Crewdesk's `usage` panel. Only a
`usage` panel collects readings, so leave one in the layout.

### 4. Theme hook

A theme dresses Crewdesk for its own layout by writing one entry, keyed by the layout's name, into
`crewdesk.themes`. Write only when something changed (compare JSON first): every write re-renders all mods.

```js
setShared("crewdesk.themes", { ...(shared("crewdesk.themes") ?? {}), "my-layout": {
  words: { "Needs you": "Waiting on you", "LINEAR": "TICKETS", "Start {id} in…": "Open {id} in…" },
  look: { card: "plain", animate: false },          // or "framed" (bordered window, hard shadow) and true (motion)
  agents: { "<address>": { name: "Ada", subtitle: "Reviewer", color: "#7fb3ff", avatar: "mods/my-theme/ada.png", avatarSmall: "mods/my-theme/ada-16.png" } },
  notes: [{ title: "Release freeze", body: "No merges after Thursday", tag: "Note" }],
} });
```

- **words**: any visible text Crewdesk shows, by its exact default text. Text with fill-ins keeps the `{name}`
  placeholders. Discord alert templates have their own slots: `alert.title` (default
  `🔔 **{name}** ({who}) {kind}`; vars `name`, `who`, `role`, `kind`) and `alert.quote.permission`,
  `alert.quote.question`, `alert.quote.other` (an extra italic line, default none). The status-line labels are
  `5h` and `week`. Missing words fall back to Crewdesk's own.
- **look**: `card` and `animate`. The default is plain cards and no motion. Accessibility: state marks always pair
  colour with a shape (● working, ! needs you, ✓ done, ✕ error, ○ idle).
- **agents**: per terminal address; any field may be left out. Without it an agent is named after its pane name,
  else its program.
- **notes**: pinned under the Tabs panel's "All" view.

Layouts with no entry get Crewdesk's plain look. Different layouts can dress it differently at the same time.

## Evaluating overlaps: what to compare

| Area | Compare |
|---|---|
| Ticket boards | sources supported, workflow mapping, status/assignee writes, key storage (Crewdesk: DPAPI, this PC only) |
| Starting work on a ticket | worktree support, base-branch choice, remote machines, first-message templates, permission handling (Crewdesk strips permission-skipping flags unless the user picks YOLO for that session) |
| Attention / alerts | how new waits are detected, duplicate-alert protection (Crewdesk: one elected copy), sounds, external alerts |
| Usage | source of numbers (Crewdesk: Claude Code status line only) |
| Agent lists | ordering, sub-agents, empty-tab handling |

## Known limits

- The credential store is Windows-only (DPAPI). Elsewhere the board and Discord show "Windows-only for now".
- Usage bars cover Claude plans through Claude Code's status line.
- Worktrees assume the remote is called `origin` and need Git on the target machine.
- Permission flags are known for Claude Code and Codex (`accept.js` PERMISSIONS); other agents start as configured.
