# Crewdesk

Agent and ticket tooling for any Herdr layout, as independent panels and dialogs that take the layout's own colours:
a Linear board with status/assignee changes and per-status stage mapping, Accept (start an agent on a ticket in a
space, a fresh worktree or a folder, with per-session permissions), Needs you (auto-show, sounds, Discord webhook
alerts with mentions), usage bars for every AI service it finds (Claude, Codex, DeepSeek) on every machine, agents by tab, a triage window for waiting agents and New space on a
machine. Themes reword and restyle it through one shared-state entry, without touching its code.

## What you see

- **board** (any block; 360–900px wide): header "LINEAR", the board's name, ↻, Board/Stage, Source, Workflow, ⚙
  (Accept setup), ×. Groups (the workspace's status columns in Linear's order, or Stage: IN PROGRESS / IN REVIEW /
  TO DO / DONE) fold on click. Cards: priority word, ID, status picker ▾, age, title, Accept, assignee picker ▾,
  labels, due date, "Agent" chips of the agents working on it. Before a key: Connect Linear / I've connected / Try with sample tickets (demo mode: sample tickets, people and usage; nothing sent anywhere, no saved key used; the header shows Leave demo instead of Source).
- **needs**: header "NEEDS YOU n", a card per waiting agent (picture, space › tab, wait time, its reason), then
  "When someone new needs you": Switch to this tab, Play sounds (Chime / Alert / Herdr's / Upload… for waiting;
  Success / Rising / Herdr's / Upload… for finished), Discord (Connect / Test / Disconnect, include the reason,
  ping with removable @mention labels and an Earlier row).
- **usage** (62px for one or two services, +19px per extra row): one service → "5-hour" and "Weekly" bars, % left,
  ↻ time to reset; several → one 16px row each (icon, name, two mini bars or a balance bar and amount). Tooltip with
  exact times and where each reading came from. Click: the usage-setup dialog (520×500): a card per service (found
  where, Shown/Hidden, DeepSeek Connect/Disconnect and "bar is full at"), and Machines (what each has, Set up, Refresh).
- **tabs**: header "AGENTS BY TAB", sort (Urgent / Recent / A–Z / Space), Active / All; a card per tab with its
  agents, sub-agents and time; empty tabs last as "???" with Dismiss and Close tab (two-step).
- Dialogs: command (500×340, no Herdr frame), accept-setup, accept-pick, accept-wt, accept-folder, newspace popup.
- **setup** (640×660, modal): "Set up Crewdesk", a card per feature (Linear board + Accept, Needs you, Usage limits,
  Agents by tab, Command window key): tick box (none ticked), status badge (Missing / Partial / You have this /
  Conflict / Already added), Needs, Found, a recommendation; Usage can add "Also set up Claude's status line". A push
  button (accent face, 6px darker bottom edge that sinks to 2px when pressed) "Install selected (n)" → a numbered list
  of every change → "Back" / "Yes, install" → a ✓/✕ log, next steps, and "Switch to <copy>" when a copy was made.
- Look: plain 6px-rounded 1px cards in theme colours; agent pictures are the program's icon on its tile; state marks
  ● working, ! needs you, ✓ done, ✕ error, ○ idle, never moving unless a theme asks for motion.

## How it behaves

- States from Herdr: idle, working, blocked (needs you), done, error (from terminals()). Sub-agents (`parent`) are
  listed under their agent.
- A new wait: the engine copy brings the `needs` panel on screen (walking the layout tree to wherever its block is:
  selects it in each stack, shows hidden ancestors) unless it's already showing, and posts one Discord message.
  Herdr's own attention sound plays; the panel only chooses its file (settings.json `sounds`).
- The engine: panels (board/needs/usage/tabs) elect one copy via shared `crewdesk.engine` `{id, at}` (claim every
  30 s, stale after 75 s); only it watches waits, so alerts never double. It also adopts settings saved by Wayfarer
  (`wayfarer.*` → `crewdesk.*`, keys from `%LOCALAPPDATA%\Wayfarer`), copying only where Crewdesk has none.
- Linear: GraphQL `https://api.linear.app/graphql`, `Authorization: <key>`, 150 issues, every 5 min and ↻. Sources:
  custom view, project, team (`/team/<KEY>/active|backlog|all`), My issues. Workflow view loads teams, statuses and
  labels; each status's stage by id (Auto = from Linear's type), label Hide/Only, show canceled, done count. Refused
  key (401): kept, the panel says so and offers Connect again. Disconnect asks twice.
- Accept: setup (mode agent/copy/off, agent from knownAgents, where team/ask/current, checkout same/worktree, default
  permissions, templates `{id} {title} {description} {branch} {url} {team}`); every session dialog has a Permissions
  row for that session only; right-click Accept opens the picker. Worktree: machine chips, repo (remembered per
  machine), branch (editable; has a worktree → Open it; on origin → track; local → reuse; else new `--no-track` from a
  filtered list of real refs after `git fetch`), folder (`<worktrees.directory>/<repo>/<branch>`, Browse… over SSH).
  Agents start with permission-skipping flags stripped unless the session picked YOLO.
- Credentials: secrets.js only; `%LOCALAPPDATA%\Crewdesk\<name>.key` (DPAPI); Connect tabs always open in a space on
  this PC (else a "Crewdesk setup" space here); keys are written to a temp file and swapped in.
- Usage: every 60 s (and when the settings poke `crewdesk.usage.poke`) runs `tools/usage-probe.sh` (`sh -c`) or
  `usage-probe.ps1` (this PC: `-File`; another Windows machine: `-EncodedCommand`) on this PC and each `ready` machine;
  the OS of a machine is found by `uname -s`, else PowerShell. Lines: `CLAUDE <usage.json>` (Crewdesk's and Wayfarer's
  files, or `~/.local/state/crewdesk` on Unix), `CODEX <newest rollout line with "rate_limits":{>` (last 8 days, 3 newest
  files), `CODEX_PRESENT`, `HAS_CLAUDE`, `HAS_NODE`. The newest reading per service wins. Codex windows: `used_percent`,
  `window_minutes` (300 → 5h, 10080 → week), `resets_at` or `resets_in_seconds` from the event's timestamp. DeepSeek:
  `GET https://api.deepseek.com/user/balance` (Bearer key) every 5 min, USD entry first; "full" = budget, else the
  balance after the last rise. A passed reset shows full. Rows: found and not hidden; Claude also shows before the first
  reading. The strip resizes its own block (`layout.resize`) when it sits in a column with a px size.
- Set up (usage-setup): `node -e <statusline-install.js> <usage-statusline.js as base64>` on that machine, after a
  second click: writes `~/.crewdesk/usage-statusline.js`, sets `statusLine` only if none (or a Crewdesk one) is set,
  keeps `settings.json.before-crewdesk`; prints OK / HAS_OTHER / UNREADABLE / ERROR.
- Keys: `mod.open:crewdesk` opens the command window on the first agent that needs you (again: closes it). The first
  time, with no Crewdesk part in the layout, no `crewdesk.setup` and nobody waiting, it opens setup instead.
- Setup detects (read-only): `git`/`node --version`, knownAgents (Claude, Codex), `~/.claude/settings.json` statusLine,
  `keys.json`, and every other mod's .js/.json for `api.linear.app`, Discord webhooks and `rate_limits`/`usage.json`
  (PowerShell or sh). Install: `layout.set` on a personal layout (the tab block's row's panel stack gets the parts, else
  a 380px column after the tab block, else the tab block is wrapped in a row); Herdr's `main`/`terminals`/`win98` get
  `layouts/<name>-crewdesk.json` written instead; keys.json written with its BOM and line endings kept; status line by
  statusline-install.js. Writes `crewdesk.setup`.

## Built from

- `mods/crewdesk/main.js` routes `props.part` (no props: the next waiting agent) and runs the engine. Modules:
  `board.js`, `linearconfig.js`, `accept.js`, `acceptwt.js`, `folders.js`, `needs.js`, `usage.js`, `tabs.js`,
  `command.js`, `newspace.js`, `setup.js`, `secrets.js`, `model.js` (`crew()`: the agent model), `theme.js` (`tr`, `word`,
  `look`, `agentInfo`, `notes`), `ui.js` (frame, crest, pip).
- `mod.json`: `{"place":"none","title":"Crewdesk","overlay":{"width":500,"height":340}}`.
- Herdr API: agents, terminals, spaces, panes, machines, layout, shared/setShared, run (`tab.new`, `space.new`,
  `layout.select`, `layout.show`, `pane.focus`, `terminal.peek`, `terminal.pin`, `tab.close`, `space.select`),
  openOverlay, exec (git, powershell), fetch, readTextFile/writeTextFile, knownAgents, pickFolder, playSound, hc read.
- Theme hook: shared `crewdesk.themes[<layout>] = { words, look: {card, animate}, agents: {address: {name,
  subtitle, color, avatar, avatarSmall}}, notes }`.
- Tools: `linear-connect.ps1`, `discord-connect.ps1`, `deepseek-connect.ps1` (hidden input, verify, DPAPI, `-Forget`),
  `usage-probe.sh` / `usage-probe.ps1` (read-only, tagged lines), `statusline-install.js`,
  `usage-statusline.js` (Claude Code statusLine; writes usage.json; labels from the theme's words `5h`/`week`),
  `make-sounds.js` (the four MP3s, square/triangle waves, lamejs).

## Watch out

- An `InputState` created while drawing makes Herdr stop rendering the view: create them in init.
- Mods can't import other mods' files: themes integrate through blocks, overlays, shared state and the theme hook.
- `<mod>.<command>` reaches shown copies only and a hidden block never starts, so the engine lives in visible panels.
- Every `setShared` re-renders all mods: themes must compare before writing `crewdesk.themes`.
- Windows-only credential store (Linear, Discord, DeepSeek); worktrees assume `origin`.
- Codex's log format isn't documented by OpenAI: the parser accepts `payload.rate_limits` / `rate_limits` /
  `msg.rate_limits` and both reset fields; a Codex install that never ran has no reading ("??").
- Windows PowerShell 5 mangles quotes in native arguments: hand scripts over as files or base64, never inline.

## Done when

- `herdr-app check mods/crewdesk` passes, and each part renders with realistic state (board in Board, Stage,
  Workflow, refused-key and menu states; needs with Discord connected; usage with a reading; tabs; command; the four
  Accept dialogs; newspace), plain and with a theme entry (words, framed, animate, notes).
- With only a `usage` strip and a `needs` panel in a layout, a new blocked agent brings `needs` on screen once.
- Connect from a space on an SSH machine still opens the Connect tab on this PC.
