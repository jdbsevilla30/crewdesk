// "Close spaces without agents" (a dialog, part "close-spaces"). The command palette's entry (mod.json "palette")
// sends crewdesk.close-empty-spaces; a shown Crewdesk panel opens this dialog (one copy only, see main.js).
// It lists every space where no tab has an agent, asks once, then closes them (space.close, already confirmed here).
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, agents, run, props, openOverlay, closeOverlay } from "herdr";
import { stop } from "./ui.js";

// spaces none of whose tabs has an agent in it
export const emptySpaces = () => {
  const busy = new Set(agents().map((a) => a.tab));
  return spaces().filter((s) => s.tabs.every((tb) => !busy.has(tb.id)));
};

export const openCloseSpaces = () =>
  openOverlay({ mod: "crewdesk", kind: "dialog", width: 420, height: 320, props: { part: "close-spaces" } });

export function closeSpacesWindow(_view, t) {
  const close = () => closeOverlay(props().overlay);
  const list = emptySpaces();
  const n = list.length;
  const button = (id, label, color, act) => div().id(id).px(12).h(28).flex().items_center().rounded(4).cursor_pointer()
    .border(1).border_color(color).text_size(13).text_color(color).hover((st) => st.bg(t.hover))
    .on_mouse_down("left", stop).on_click(act).child(label);

  return v_flex().size_full().bg(t.popover).p(16).gap(10)
    .child(div().text_size(14).text_color(t.foreground)
      .child(n ? `Close ${n} ${n === 1 ? "space" : "spaces"} without agents?` : "Every space has an agent in it."))
    .when(n > 0, (el) => el.child(div().text_size(12).text_color(t.dim)
      .child("These have no agent in any tab. Closing them ends their terminals.")))
    .child(v_flex().id("cs-list").flex_1().min_h(0).gap(2).overflow_y_scrollbar()
      .children(list.map((s) => h_flex().gap(8).items_center().px(6).h(22)
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(s.name))
        .child(div().flex_none().text_size(12).text_color(t.dim)
          .child(`${s.tabs.length} ${s.tabs.length === 1 ? "tab" : "tabs"}${s.machine ? ` · ${s.machine}` : ""}`)))))
    .child(h_flex().gap(8).items_center().child(div().flex_1())
      .child(button("cs-keep", n ? "Keep" : "OK", t.muted, close))
      .when(n > 0, (el) => el.child(button("cs-close", `Close ${n}`, t.ansi1, () => {
        for (const s of emptySpaces()) run("space.close", { id: s.id, confirmed: true });
        close();
      }))));
}
