# Crewdesk

Herdr's own window with a crew desk built in: your Linear board stands beside the terminal, so you see each ticket,
which agent works on it and whether it waits on you, and one **Accept** starts an agent on a ticket (in a fresh git
worktree if you like). Usage bars for Claude, Codex and DeepSeek sit under the search box, and a **Needs you** panel
takes the board's place when an agent starts waiting. It has no colours of its own: it wears your Herdr theme.

![Crewdesk](preview.png)

## What you see

Left to right, as Herdr's `main` layout with two additions:

- **Sidebar** (268px), top to bottom:
  - Search or run, Ctrl⇧P, the sidebar button (46px; Herdr's `sheet-side` top).
  - **Usage strip** (62px, growing 19px per service past two): one row per AI service found (Claude, Codex, DeepSeek), each with a name, an icon, a
    "5h" and a "week" mini bar with % left, or for DeepSeek a balance bar and the dollar amount. One service alone
    shows two full-width bars instead. Click: the usage setup window.
  - Spaces, then Agents grouped Needs you / Working / Idle (shared height), then This computer and settings (32px).
- **Work area**: Herdr's tab row (46px) with the active tab's panes below, 8px margins right and below.
- **Crewdesk column** (440px, 280–900 when dragged) right of the panes, shown from the start:
  - **Board**: header "LINEAR", the board's name, ↻, Board/Stage, Source, Workflow, ⚙, ×. Collapsible groups
    (Linear's own status columns, or IN PROGRESS / IN REVIEW / TO DO / DONE) with counts. Each card: a priority
    tag (Urgent red, High amber, Medium blue, Low grey outline), the ID, status ▾, age, title, **Accept**, assignee
    ▾, labels, due date, and "Agent" chips for the agents on it (their program icon and a state dot). Before a
    Linear key: Connect Linear / I've connected / Try with sample tickets.
  - **Needs you** (same place, swapped in): "NEEDS YOU n", a card per waiting agent (picture, space › tab, wait,
    its reason), then alert settings: switch to the tab, sounds, Discord.
- Cards are plain 6px-rounded 1px outlines in the theme's colours.

## How it behaves

- Agent states come from Herdr: working (yellow dot / spinner), blocked = needs you (red "!"), done (✓),
  idle (○), error (✕). They show on the board's Agent chips, in the sidebar's Agents list and in Needs you.
- When an agent starts waiting, Crewdesk brings **Needs you** on screen (selects it in the stack, shows the column
  if hidden), plays the chosen sound and, if connected, posts one Discord message.
- **Accept** on a card: the first time, a setup window (start an agent / copy the brief / off; which agent; where;
  same folder or new worktree; first message and tab name templates; default permissions). Then it picks a space
  (remembered per Linear team), shows the worktree it will make (machine, repo, branch from Linear, folder) and
  starts the agent in a new tab, briefed with the ticket. Right-click Accept always asks where.
- Status ▾ and assignee ▾ change the ticket in Linear. ↻ reloads; it also reloads every 5 minutes.
- × on the board hides the column. Herdr's **Files** and **Changes** buttons in the tab row open their panels in
  the same column.
- The usage strip refreshes every 60 s on this PC and on every SSH machine Herdr knows.
- Without a Linear key, **Try with sample tickets** fills the board, agents and usage with demo data (the preview);
  nothing is sent anywhere.

## Built from

- `layouts/crewdesk.json`: Herdr's shipped `main` (titlebar none, chrome background, terminal padding [6,18], its
  options pane_gaps / sidebar_button / space_marks / helpers) with:
  - in `#sidebar`, after `#sidebar-top`: block `#crewdesk-usage` 62px, `{ "mod": "crewdesk", "props": { "part": "usage" } }`;
  - `#panel` (column right of `#main` in `#sheet`) not hidden, 440px; its stack `#panel-body` has
    `#crewdesk-board` (`part: "board"`, active) and `#crewdesk-needs` (`part: "needs"`) before main's `#files`
    and `#changes`.
- Shipped mods it uses: `sheet-side` (top, spaces, agents, foot), `sheet-tabs`, `files`, `changes`, and main's
  pane look.
- `mods/crewdesk/`: the Crewdesk mod. Its own `mods/crewdesk/RECIPE.md` is the brief for every part, dialog and
  tool. It calls Linear's GraphQL API, Discord webhooks and DeepSeek's balance API; it runs `git`, PowerShell / `sh`
  (usage probes, also over SSH) and `node` (status line install); it reads Claude's and Codex's usage files.
- Optional key: bind `"mod.open:crewdesk"` in `keys.json` (`examples/keys.json` uses Ctrl+Shift+A) to open the
  command window on the next agent waiting on you.

## Watch out

- Crewdesk's ×, and its show-on-wait, act on the node id `panel`: keep the column's id `panel` and its stack's
  `panel-body`, or those stop working.
- `sheet-tabs` remembers the panel per space but only Files or Changes: after a space switch the column hides when it
  showed the board. A new wait brings it back; so do Files / Changes and switching to the board with
  `layout.select { stack: "panel-body", child: "crewdesk-board" }` and `layout.show { id: "panel" }`.
- Agents by tab (`part: "tabs"`) is left out: nothing in this layout would switch the stack to it. Add it to
  `#panel-body` with a key that selects it if you want it.
- The usage strip resizes its own block (`layout.resize`, 62px for one or two services, `27 + 16n + 3(n−1)` for n)
  only because it is a px-sized block inside a column: give it a weight or put it in a row and a third service is
  clipped.
- Credentials (Linear, Discord, DeepSeek) are stored with Windows DPAPI: Connect works on Windows only. Worktrees
  assume a remote named `origin`.
- The layout name `crewdesk` and the mod name `crewdesk` are separate namespaces; renaming the mod means changing
  the three `"mod": "crewdesk"` entries.

## Done when

- `herdr-app check mods/crewdesk` passes and `layouts/crewdesk.json` loads with no `layouts/crewdesk.error`.
- `layout.switch {"name":"crewdesk"}` shows the sidebar with the usage strip under the search box and the board
  column right of the panes, as in the preview.
- Try with sample tickets fills the board; a sample ticket's Accept opens the Accept setup window.
- With an agent waiting on you, the column switches to Needs you; × hides the column; Files and Changes open in it.
