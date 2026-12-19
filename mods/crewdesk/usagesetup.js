// Usage settings (dialog, part "usage-setup"; opened by clicking the usage strip).
//   · every service Crewdesk knows, whether it was found and where, Show/Hide
//   · per machine (this PC and each SSH machine): what was found there; "Set up" puts Claude's status line there
//     (tools/statusline-install.js through node; only after a second click, only if no other status line is set)
//   · DeepSeek: Connect / Disconnect (the key: DPAPI on this PC, like Linear's), and when the bar counts as full
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, shared, setShared, closeOverlay, props, checking } from "herdr";
import { frame, stop } from "./ui.js";
import { tr } from "./theme.js";
import { ago } from "./model.js";
import { READINGS, POKE, usageRows, usagePrefs, saveUsagePrefs, machineLabel, toolText, b64, utf8, until } from "./usage.js";
import { connectSecret, forgetSecret, secretsSupported } from "./secrets.js";
import { openSetup } from "./setup.js";

const button = (t, id, label, tip, act, gold = false) => div().id(id).px(8).h(24).flex().flex_none().items_center().rounded(3).cursor_pointer()
  .border(2).border_color(gold ? t.input : t.border).bg(gold ? t.selected : t.popover).text_size(12).text_color(gold ? t.foreground : t.muted)
  .hover((s) => s.bg(t.hover)).tooltip(tip).on_mouse_down("left", stop).on_click(act).child(label);
const poke = () => setShared(POKE, Date.now());

export function usageSetupInit(view) {
  const p = usagePrefs();
  view.budget = InputState.new({ value: p.budget > 0 ? String(p.budget) : "", placeholder: "blank: your last top-up" });
  view.budget.on("change", () => {
    const n = Number(view.budget.value().replace(/[^0-9.]/g, ""));
    saveUsagePrefs({ budget: n > 0 ? n : null });
  });
  view.setup = {};      // machine → { confirm, busy, msg }
  if (!checking()) poke();
}

export async function installStatusLine(view, m) {
  const st = (view.setup[m] = { busy: true });
  try {
    const installer = await toolText(view, "statusline-install.js");
    const script = await toolText(view, "usage-statusline.js");
    if (!installer || !script) throw new Error("Crewdesk's tools folder is missing files");
    const r = await exec("node", ["-e", installer, b64(utf8(script))], { on: m || undefined, timeout: 40000 });
    const out = (r.stdout ?? "").trim().split(/\r?\n/).pop() ?? "";
    st.msg = out === "OK" ? "Done. Send any message in Claude there and its bars appear within a minute."
      : out.startsWith("HAS_OTHER") ? `It already has a status line (${out.slice(10) || "a command"}), so it was left alone. The script is at ~/.crewdesk/usage-statusline.js: run it from your status line to add Crewdesk's reading.`
      : out === "UNREADABLE" ? "Its ~/.claude/settings.json isn't valid JSON, so nothing was changed."
      : `Didn't work: ${out.replace(/^ERROR /, "") || (r.stderr ?? "").trim().slice(0, 160) || `exit ${r.code}`}`;
  } catch (e) {
    st.msg = `Didn't work: ${String(e?.message ?? e).slice(0, 160)}`;
  }
  st.busy = false;
  poke();
}

function serviceCard(t, view, row) {
  const toggle = button(t, `us-hide-${row.id}`, row.hidden ? "Hidden" : "Shown", row.hidden ? "Show this row in the strip" : "Hide this row from the strip",
    () => saveUsagePrefs({ hidden: { ...(usagePrefs().hidden ?? {}), [row.id]: !row.hidden } }), !row.hidden);
  let status;
  if (row.id === "deepseek") {
    const m = row.money;
    status = !secretsSupported() ? "Saving the key is Windows-only for now."
      : !row.found ? "Not connected. Pay-as-you-go, so it shows your balance, not a limit."
      : m?.error ? `Connected · ${m.error}`
      : `Connected · ${m?.text ?? "??"} left${m?.full ? ` · bar full at ${m.full.toFixed(2)} ${m.currency} (${m.budget ? "your budget" : "your last top-up"})` : ""}`;
  } else if (row.reading) {
    const parts = row.windows.map((x) => `${x.long} ${x.w ? `${x.w.left}%` : "??"}${x.w?.resets ? ` (↻ ${until(x.w.resets)})` : ""}`);
    status = `${parts.join(" · ")} · from ${machineLabel(row.machine)}, ${ago(row.at) === "now" ? "just now" : `${ago(row.at)} ago`}`;
  } else if (row.found && shared(READINGS)) {
    status = "Installed, no reading yet: set up its status line below, then send it a message.";
  } else if (row.id === "codex" && row.on.length) {
    status = `Installed on ${row.on.map(machineLabel).join(", ")} but not used yet: its row appears after its first message.`;
  } else status = row.id === "claude" ? "Not found on any connected machine." : "Not found. Install Codex and run it once; its row appears by itself.";

  const body = v_flex().gap(4)
    .child(h_flex().gap(8).items_center()
      .child(div().flex_1().text_size(13).text_color(t.foreground).child(row.name))
      .when(row.id === "deepseek" && secretsSupported(), (el) => el.child(row.found
        ? button(t, "us-ds-off", view.dsConfirm ? "Really disconnect?" : "Disconnect", "Delete the saved DeepSeek key from this PC", (_e, cx) => {
            if (!view.dsConfirm) { view.dsConfirm = true; cx.notify(); return; }
            view.dsConfirm = false;
            cx.spawn(async (cx) => { await forgetSecret("deepseek"); poke(); cx.notify(); });
          })
        : button(t, "us-ds-on", "Connect", "Opens a tab with the steps; paste your DeepSeek API key there (hidden, saved encrypted on this PC)",
            () => connectSecret("deepseek"), true)))
      .child(toggle))
    .child(div().text_size(12).text_color(row.found ? t.muted : t.dim).child(status));

  if (row.id === "deepseek" && row.found) {
    body.child(h_flex().gap(6).items_center()
      .child(div().flex_none().text_size(12).text_color(t.muted).child("Bar is full at"))
      .child(div().w(150).h(24).px(6).rounded(3).border(1).border_color(t.border).bg(t.background).flex().items_center()
        .child(Input.new(view.budget).flex_1().h_full().text_size(12).text_color(t.foreground)))
      .child(div().text_size(12).text_color(t.dim).child("(a monthly budget, say)")));
  }
  return frame(t, `us-card-${row.id}`, body, { pad: 8 });
}

function machinesCard(t, view) {
  const per = shared(READINGS)?.machines ?? {};
  const names = Object.keys(per).sort((a, b) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b)));
  const lines = names.map((m) => {
    const x = per[m] ?? {};
    const st = view.setup[m];
    const found = x.error ? `couldn't check: ${x.error}` : [
      x.claude ? `Claude ✓ (${ago(x.claude.at) === "now" ? "now" : `${ago(x.claude.at)} ago`})` : x.hasClaude ? "Claude: no status line" : null,
      x.codex ? "Codex ✓" : x.codexPresent ? "Codex: no reading yet" : null,
    ].filter(Boolean).join(" · ") || "no AI tools found";
    // Claude is there but nothing reports its limits: offer to put the status line there (needs node)
    const canSetup = !x.error && x.hasClaude && !x.claude;
    const row = h_flex().id(`us-m-${m || "here"}`).gap(8).items_center()
      .child(div().w(110).flex_none().truncate().text_size(12).text_color(t.foreground).child(machineLabel(m)))
      .child(div().flex_1().min_w(0).text_size(12).text_color(t.muted).child(found))
      .when(canSetup && !st?.busy && x.hasNode, (el) => el.child(button(t, `us-setup-${m || "here"}`, st?.confirm ? "Yes, set up" : "Set up",
        "Puts Crewdesk's status line on this machine so Claude reports its limits from there", (_e, cx) => {
          if (!st?.confirm) { view.setup[m] = { confirm: true }; cx.notify(); return; }
          cx.spawn(async (cx) => { cx.notify(); await installStatusLine(view, m); cx.notify(); });
        }, Boolean(st?.confirm))))
      .when(Boolean(st?.busy), (el) => el.child(div().text_size(12).text_color(t.dim).child("Setting up…")));
    const extra = st?.confirm && !st.busy ? `Adds Claude Code's status line to ~/.claude/settings.json on ${machineLabel(m)}, only if it has none (the old file is kept as settings.json.before-crewdesk).`
      : st?.msg ? st.msg
      : canSetup && !x.hasNode ? "Claude is there but Node.js isn't, so Set up can't run. See the README's \"Usage on SSH machines\"." : null;
    return v_flex().gap(2).child(row).when(Boolean(extra), (el) => el.child(div().pl(118).text_size(11).text_color(t.dim).child(extra)));
  });
  return frame(t, "us-machines", v_flex().gap(6)
    .child(h_flex().gap(8).items_center()
      .child(div().flex_1().text_size(13).text_color(t.foreground).child("Machines"))
      .child(button(t, "us-refresh", "Refresh", "Check every machine again now", () => poke())))
    .child(div().text_size(11).text_color(t.dim).child("This PC and every SSH machine Herdr is connected to are checked about once a minute (read-only). Limits belong to your account, so the newest reading from any machine is shown."))
    .children(lines.length ? lines : [div().text_size(12).text_color(t.dim).child("Checking…")]), { pad: 8 });
}

export function usageSetupWindow(view, t) {
  const rows = usageRows({ all: true });
  return v_flex().id("us-root").size_full().bg(t.popover).p(12).gap(8)
    .child(h_flex().items_center().gap(8)
      .child(div().flex_1().text_size(14).text_color(t.foreground).child(tr("Usage limits")))
      .child(button(t, "us-features", "Choose features…", "Crewdesk's setup: pick which panels and keys to add", () => { closeOverlay(props().overlay); openSetup(); }))
      .child(button(t, "us-close", "Close", "", () => closeOverlay(props().overlay))))
    .child(div().text_size(12).text_color(t.muted).child("Rows appear by themselves for the AI tools Crewdesk finds, and stay away for the ones it doesn't."))
    .child(v_flex().id("us-scroll").flex_1().min_h(0).gap(8).overflow_y_scrollbar()
      .children(rows.map((r) => serviceCard(t, view, r)))
      .child(machinesCard(t, view)));
}
