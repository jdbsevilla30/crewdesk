// "New space on…" (a popup: openOverlay({ mod: "crewdesk", kind: "popup", width: 280, height: 260, props: { part: "newspace" } })). One line per place a space can live: this computer, then every
// SSH machine Herdr knows (`hc machine ls`; each runs its own herdr-core, so its agents report states like local ones).
// Reachable ones start a space there (space.new {machine}); unreachable ones say so. "Add a machine (SSH)…" opens
// Herdr's Settings › Machines, which lists the hosts in ~/.ssh/config and pairs them.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { machines, run, props, closeOverlay } from "herdr";
import { stop, machineTag } from "./ui.js";
import { tr } from "./theme.js";

export function newSpaceMenu(view, t) {
  const close = () => closeOverlay(props().overlay);
  const ms = machines().filter((m) => m.name);   // this computer is listed first, below
  const row = (id, title, sub, badge, ready, act) => h_flex().id(id).h(36).px(8).gap(8).items_center().rounded(3)
    .when(ready, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(() => { close(); act(); }))
    .on_mouse_down("left", stop)
    .child(v_flex().flex_1().min_w(0)
      .child(div().truncate().text_size(12).text_color(ready ? t.foreground : t.dim).child(title))
      .child(div().truncate().text_size(12).text_color(t.dim).child(sub)))
    .when(Boolean(badge), (el) => el.child(badge));

  return v_flex().size_full().bg(t.popover).border(2).border_color(t.muted).rounded(4).p(6).gap(2)
    .child(div().px(8).pt(2).pb(4).text_size(12).text_color(t.input).child(tr("NEW SPACE ON…")))
    .child(row("ns-local", tr("This computer"), "Local terminals and agents", null, true,
      () => run("space.new", { machine: "" })))
    .children(ms.map((m) => {
      const ready = m.layout !== "unavailable";
      return row(`ns-${m.name}`, m.name,
        m.layout === "unavailable" ? "Unreachable right now (SSH machine)" : m.layout === "loading" ? "Connecting… (SSH machine)" : "SSH machine: agents run there",
        machineTag(t, m.name), ready, () => run("space.new", { machine: m.name }));
    }))
    .child(div().h(1).mx(6).my(4).bg(t.border))
    .child(row("ns-add", "Add a machine (SSH)…", "Settings › Machines: pick a host from ~/.ssh/config", null, true,
      () => run("app.settings", { section: "machines" })));
}
