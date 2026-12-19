# Crewdesk

**Run a crew of AI coding agents from your Linear board, inside [Herdr](https://herdr.dev).**

Crewdesk adds a Linear board you can work from, one-click **Accept** that starts an agent on a ticket (in a fresh git
worktree if you like), a **Needs you** panel with sounds and Discord alerts, usage-limit bars for Claude, Codex and
DeepSeek, an agents-by-tab overview and a triage window for agents waiting on you.

![Crewdesk: a Linear board beside the agents working its tickets](preview.png)

<sub>Sample data from Crewdesk's demo mode. Each card shows the agents working on it, matched by branch or tab name.</sub>

It has no look of its own beyond your theme's colours. Every feature is a separate panel or dialog you can adopt
alone, and a theme can reword, restyle and add avatars to it without touching its code.

> **Integrating Crewdesk into an existing theme?** Read [INTEGRATION.md](INTEGRATION.md) first. It is mandatory for
> developers and AI agents: audit the target theme, present the features, and ask before changing anything.

## Screenshots

| Needs you | Command window | Agents by tab |
|---|---|---|
| ![Needs you: every agent waiting on you, with alert settings](https://github.com/jdbsevilla30/crewdesk/raw/main/docs/screenshots/needs-you.png) | ![The command window: why an agent is waiting and the bottom of its screen](https://github.com/jdbsevilla30/crewdesk/raw/main/docs/screenshots/command.png) | ![Agents by tab: every tab with its agents and what they're doing](https://github.com/jdbsevilla30/crewdesk/raw/main/docs/screenshots/tabs.png) |
| Every agent waiting on you; it comes on screen when a new one starts waiting. Sounds and Discord alerts are optional. | Why an agent is waiting and the bottom of its screen: Respond, Peek, Zoom, Pin or Later. Ctrl+Shift+A opens it. | Every tab with its agents and sub-agents and what each is doing. |

## Features

| Feature | How you add it | What it needs |
|---|---|---|
| **Linear board**: tickets from any view, project, team or My-issues URL; your workflow's own columns or four stages; status and assignee changes; "taken by" the agents working on a ticket; label filters; per-status stage mapping | panel `board` | A Linear personal API key (Connect, in the panel) |
| **Accept**: start an agent on a ticket in a space, a new worktree (repo, branch, base branch, folder, on any SSH machine) or a folder; templates for the first message and tab name; per-session permissions (Ask first / Auto-accept edits / YOLO) | the board's Accept button, or the `accept-*` dialogs | Git on the machine for worktrees |
| **Needs you**: every agent waiting on you; brings itself on screen when a new one starts waiting; alert sounds (4 originals, Herdr's or your own MP3); Discord webhook alerts with @mentions | panel `needs` | A Discord webhook (optional) |
| **Usage**: a row per AI service it finds, on this PC and your SSH machines: Claude's and Codex's 5-hour and weekly limits with reset times, DeepSeek's balance; rows hide themselves when a service isn't there | panel `usage` (click it for settings) | Claude: its status line (one click per machine). Codex: nothing. DeepSeek: an API key (Connect) |
| **Agents by tab**: every tab with its agents and sub-agents, sortable, empty tabs dismissable or closable | panel `tabs` | — |
| **Command window**: why an agent is waiting, the bottom of its screen, Respond / Peek / Zoom / Pin / Later | dialog `command`, or a key (`mod.open:crewdesk`) | — |
| **New space on…**: this computer or any SSH machine Herdr knows | popup `newspace` | — |

All credentials stay on the PC running the Herdr window (Windows DPAPI-encrypted, never on SSH machines). Spaces on
every machine are served from there, so remote machines need no keys.

## Install

**Easiest: ask the AI agent in Herdr.** In any Herdr terminal running an agent (Claude Code, Codex…), say:

```
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/jdbsevilla30/crewdesk/tree/main/mods/crewdesk
Follow its INTEGRATION.md.
```

The agent downloads it, checks your current theme, lists what Crewdesk would add, asks which features you want, and
adds only those.

### First-time setup: pick only what you want

Crewdesk is one mod folder, but you don't have to use all of it. A feature does nothing until its panel or dialog is
in your layout, and each one's dependencies are needed only if you pick it:

| If you want… | You'll need | Skip it and you skip |
|---|---|---|
| Linear board + Accept | a Linear API key; Git for worktrees | the key, the Linear calls |
| Needs you | nothing (Discord webhook optional) | the alerts and sounds |
| Usage | Node.js for Claude's row; nothing for Codex; a key for DeepSeek | the status-line change, the probes |
| Agents by tab, Command window, New space | nothing | — |

**The setup window.** A fresh install opens it in Herdr (later: the usage strip's settings › **Choose
features…**, or `mod.open:crewdesk` in the command palette). It checks this PC first, shows a card per feature with
what it found and a tick box (nothing ticked for you), and a big **Install selected** button. That button lists every
change and asks **Yes, install** before it touches anything: panels go into your layout's own side panel if it has
one, or a column beside your tabs (Herdr's read-only layouts get your own copy instead); the command-window key is
added only if it's free; Claude's status line only if you tick it and have none.

With an AI agent instead, it first **detects what you already have**: another ticket board, an alert panel, a usage widget,
Herdr's worktree mod, a Claude Code status line, a key already bound to Ctrl+Shift+A, Git and Node.js on each
machine. It marks each feature as missing, partial, already covered or conflicting, and recommends keeping yours
where yours is as good. Nothing is pre-selected, existing setups are never overwritten without your OK, and you can
add more features later just by placing their panels. Details: [INTEGRATION.md](INTEGRATION.md#first-time-setup-install-only-what-you-want).

**Or one command, then the agent for the layout:**

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/jdbsevilla30/crewdesk/main/install.ps1 | iex
```

macOS / Linux:

```sh
curl -fsSL https://raw.githubusercontent.com/jdbsevilla30/crewdesk/main/install.sh | sh
```

It puts `mods/crewdesk` in your Herdr home and checks it, then lists what it found already on this machine (Git,
Node.js, Claude Code, Codex, an existing status line, other boards or alert panels, a taken Ctrl+Shift+A). On a first
install it opens the setup window in Herdr, where you pick features. An existing copy is moved to
`crewdesk-backups/` (next to `mods/`), and nothing else is touched. Prefer an agent? Ask it: *"Add Crewdesk to my
layout. Follow mods/crewdesk/INTEGRATION.md."*

**Or by hand:** copy `mods/crewdesk/` into `~/.config/herdr-app/mods/`, run `herdr-app check` on it, and add panels
(next section). Herdr's own layouts are read-only: clone one first (`herdr-app do layout.clone '{"name":"main","as":"my-layout"}'`).

Afterwards, connect your own Linear key and Discord webhook from the panels. Optional: merge `examples/keys.json`
into your `keys.json` (Ctrl+Shift+A: the next agent that needs you).

**Just looking?** The board's **Try with sample tickets** shows Crewdesk with sample data (the screenshots above). In demo
mode nothing is sent anywhere and no saved key is used; **Leave demo** goes back.

Requirements: Herdr 0.1.17 or later. The credential store (Linear key, Discord webhook, DeepSeek key) is Windows-only
for now; the other features work everywhere. Usage bars read Claude Code's status line (claude.ai plans) and Codex's
own session logs.

## Add panels to a layout

Each panel is a block:

```json
{ "id": "linear", "type": "block", "content": { "mod": "crewdesk", "props": { "part": "board" } } }
```

`part` is `board`, `needs`, `usage` or `tabs`. They size to any block; `usage` fits in about 62px of height.
See `examples/layout-snippets.json` for a right-hand panel stack with all four.

**At least one Crewdesk panel must be in the layout** for background duties to run (Needs-you alerts and Discord
posts). The panels elect one copy to do them, so several panels never double-post. The `usage` strip is a small,
always-visible choice.

Dialogs open from any mod:

```js
openOverlay({ mod: "crewdesk", kind: "dialog", width: 500, height: 340, frame: "none", props: { part: "command", address } });
openOverlay({ mod: "crewdesk", kind: "popup", width: 280, height: 260, props: { part: "newspace" } });
```

## Configure

Everything is set in the panels and saved per person in Herdr's shared state. Nothing is hardcoded to a workspace:

- **Linear**: Connect (key), Source (any Linear URL), Board/Stage grouping, and **Workflow**: each status's stage
  (or Linear's own status type by default), label Hide/Only filters, canceled tickets, how many done tickets to list.
  Teams, statuses and labels come from the API.
- **Accept**: the ⚙ on the board: agent (any installed one Herdr knows), where (remember per team, ask, current
  space), checkout (same folder or worktree), default permissions, message and tab-name templates.
- **Needs you**: auto-show, sounds, Discord (Connect, Test, Disconnect), include-the-reason, mentions.
- **Usage**: click the strip. Each service shows whether it was found and where, with Show/Hide.
  - *Claude* reports its limits only through Claude Code's status line. In the settings, **Set up** next to a machine
    puts it there (on this PC or an SSH machine; it needs Node.js there, and changes `~/.claude/settings.json` only if
    it has no status line yet, keeping a backup). By hand, with your own path:
    ```json
    "statusLine": { "type": "command", "command": "node <home>/.config/herdr-app/mods/crewdesk/tools/usage-statusline.js" }
    ```
  - *Codex* needs nothing: its own session logs (`~/.codex/sessions`) carry its limits. The row appears once Codex has
    sent a message on any connected machine (installed but unused: listed in settings, no row).
  - *DeepSeek* is pay as you go, so it shows your balance: **Connect** (a DeepSeek API key, saved like the Linear key;
    used only for `GET /user/balance`). The bar is full at your budget, or at the balance after your last top-up.

### Usage on SSH machines

Agents running on another computer count too. About once a minute the strip runs a small read-only check
(`tools/usage-probe.sh` or `usage-probe.ps1`) on this PC and every SSH machine Herdr is connected to, and shows the
newest reading of each service: limits belong to your account, not to a machine. Codex there needs nothing. Claude
there needs its status line on that machine (Set up, above). DeepSeek is read from this PC only.

## Theming (optional)

A theme dresses Crewdesk through one shared-state entry per layout. See [INTEGRATION.md](INTEGRATION.md#theme-hook):
reword any visible text, ask for framed cards and motion, give agents names, subtitles and avatars, pin notes.

## Files and data

- `mods/crewdesk/`: the mod. `main.js` routes parts; `theme.js` is the theme hook; one module per feature.
- `tools/`: Connect scripts (Linear, Discord, DeepSeek), the usage status line and its installer, the usage probes,
  the sound generator, the installers.
- Shared state: `crewdesk.*` keys (see INTEGRATION.md). Secrets: `%LOCALAPPDATA%\Crewdesk\`.
- Settings saved by Wayfarer (the theme Crewdesk was extracted from) are adopted once, never overwritten.

## License

MIT (see LICENSE). A few helpers in `acceptwt.js` are adapted from Herdr's `worktree` mod (Apache-2.0,
`licenses/Herdr-Apache-2.0.txt`). The sounds are original and generated by `tools/make-sounds.js`.
