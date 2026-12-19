# Changelog

## 0.2.0 (2026-12-04)

### New
- **Usage for several AI services.** A row per service found: Claude and Codex limits (Codex read from its own
  session logs, no setup), DeepSeek's balance (Connect a key; the bar is full at your budget or last top-up).
  Services that aren't there get no row; any row can be hidden. The strip grows its block to fit.
- **Usage across machines.** A read-only check runs on this PC and every connected SSH machine; the newest reading
  wins. **Set up** puts Claude's status line on a machine in one click (only if it has none; a backup is kept).
- Usage settings: click the strip.

## 0.1.0 (2026-11-29)

First release, extracted from the Wayfarer theme.

### New
- **Linear board.** Any view, project, team or My-issues URL; workflow columns or four stages; status and assignee
  changes; "taken by" matching; Workflow settings from the API (status stages, label Hide/Only, canceled, done count).
- **Accept.** Start an agent on a ticket in a space, a new worktree (any machine, any base branch) or a folder, with
  templates and per-session permissions.
- **Needs you.** Auto-show wherever the panel sits, alert sounds with upload, Discord webhook alerts with mentions.
- **Usage limits.** Claude 5-hour and weekly bars from Claude Code's status line.
- **Agents by tab**, the **command window** and **New space on…**.
- **Theme hook.** Words, look, agent names/avatars and pinned notes per layout, with no code changes.
- Credentials on this PC only (DPAPI); settings and keys saved by Wayfarer are adopted once.
