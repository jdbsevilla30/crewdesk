# Changelog

## Unreleased

### New
- **Close spaces without agents, from the command palette.** *Close spaces without agents* lists every space with no
  agent in any tab and closes them after one confirm (no second prompt per space). A Crewdesk panel has to be shown
  for it to answer.
  `examples/keys.json` suggests Ctrl+Shift+Backspace for it.

### Removed
- **The Agents by tab panel (`part: "tabs"`).** Herdr's own agents list in the sidebar covers it. Layouts that still
  have a `tabs` block show it empty; remove the block. Its theme `notes` went with it.
- Crewdesk no longer reads settings, keys or usage files left by the theme it was extracted from: it only uses its
  own `crewdesk.*` settings and `%LOCALAPPDATA%\Crewdesk`.

## 1.1.0 (2026-12-23)

### New
- **Pick only what you want at first-time setup.** README and INTEGRATION.md now have a first-time setup: the agent
  first detects what you already have (other boards, alert panels, usage widgets, Herdr's worktree mod, a Claude Code
  status line, a taken Ctrl+Shift+A, Git and Node.js), marks each feature missing / partial / covered / conflicting,
  pre-selects nothing and adds only the features you pick, with only their dependencies.
- **A setup window with an Install button.** A fresh install opens it in Herdr; later it's under the usage settings
  (Choose features…). It checks this PC, shows a card per feature with what it found, nothing ticked, and a push
  button that lists every change and asks before installing. Herdr's read-only layouts get your own copy.
- The installers list what they found already on the machine (read-only), and open the setup window on a first
  install.
- **Close every space without agents.** In Agents by tab, under All, the EMPTY header has *Close N spaces without
  agents*: it names them and asks first, then closes each space where no tab has an agent.
- **A ready-made Herdr layout.** `layouts/crewdesk.json` is Herdr's main layout with the usage strip in the
  sidebar and the board and Needs you in the side column, shown from the start.

## 1.0.0 (2026-12-20)

First public release.

### New
- **Demo mode.** "Try with sample tickets" on the board (before connecting Linear) shows Crewdesk with sample
  tickets, people and usage readings. While it's on, no saved key is read, saved or deleted, nothing is sent to Linear,
  Discord or DeepSeek, and status/assignee changes stay in memory. "Leave demo" goes back.
- Screenshots and a one-line install in the README; `preview.png` for the Herdr gallery.

### Fixed
- Usage: "100%" no longer wraps in the compact rows.
- The one-line installers point at this repository by default.

## 0.2.0 (2026-12-04)

### New
- **Usage for several AI services.** A row per service found: Claude and Codex limits (Codex read from its own
  session logs, no setup), DeepSeek's balance (Connect a key; the bar is full at your budget or last top-up).
  Services that aren't there get no row; any row can be hidden. The strip grows its block to fit.
- **Usage across machines.** A read-only check runs on this PC and every connected SSH machine; the newest reading
  wins. **Set up** puts Claude's status line on a machine in one click (only if it has none; a backup is kept).
- Usage settings: click the strip.

## 0.1.0 (2026-11-29)

First release.

### New
- **Linear board.** Any view, project, team or My-issues URL; workflow columns or four stages; status and assignee
  changes; "taken by" matching; Workflow settings from the API (status stages, label Hide/Only, canceled, done count).
- **Accept.** Start an agent on a ticket in a space, a new worktree (any machine, any base branch) or a folder, with
  templates and per-session permissions.
- **Needs you.** Auto-show wherever the panel sits, alert sounds with upload, Discord webhook alerts with mentions.
- **Usage limits.** Claude 5-hour and weekly bars from Claude Code's status line.
- **Agents by tab**, the **command window** and **New space on…**.
- **Theme hook.** Words, look, agent names/avatars and pinned notes per layout, with no code changes.
- Credentials on this PC only (DPAPI).
