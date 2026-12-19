// Crewdesk's small shared look, drawn only with theme() colours so it sits in any theme. A theme can ask for a
// framed card and motion (theme.js look); the default is a plain card and nothing moving.
import { div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { STATE, stateColor } from "./model.js";
import { look, machineColor } from "./theme.js";

export const stop = (_e, cx) => cx.stop_propagation();

// A card. `hot`: it wants attention (accent border). look.card "framed": a bordered window with a hard shadow.
export function frame(t, id, inner, { hot = false, pad = 6 } = {}) {
  if (look().card === "framed") {
    return div().id(id).relative().pr(2).pb(2).flex_none()
      .child(div().absolute().left(2).top(2).right(0).bottom(0).rounded(4).bg("#02031099"))
      .child(div().rounded(4).bg("#04061a").p(1)
        .child(div().rounded(3).border(2).border_color(hot ? t.input : t.muted).bg(t.popover).p(pad).child(inner)));
  }
  return div().id(id).flex_none().rounded(6).border(1).border_color(hot ? t.accent : t.border).bg(t.surface).p(pad).child(inner);
}

// An agent's picture: the theme's avatar if it gives one, else the program's icon on its tile, else an initial.
// The border is the state's colour.
export function crest(t, h, size = 36) {
  const edge = stateColor(t, h.state);
  const p = h.a?.program ?? {};
  const glyph = h.avatar ? image(size < 36 && h.avatarSmall ? h.avatarSmall : h.avatar).size(size >= 36 ? 32 : 16)
    : p.icon ? (p.tint ? svg(p.icon).size(Math.round(size * 0.55)).text_color(p.color ?? t.foreground) : image(p.icon).size(Math.round(size * 0.6)))
    : div().text_size(Math.max(10, Math.round(size * 0.4))).text_color(t.foreground).child((h.name ?? "?").slice(0, 1).toUpperCase());
  const el = div().relative().size(size).flex_none().rounded(look().card === "framed" ? 3 : 6).border(2).border_color(edge)
    .bg(h.avatar ? `${h.role?.color ?? "#8b95a7"}40` : (p.tile ?? t.raised)).flex().items_center().justify_center().overflow_hidden().child(glyph);
  if (h.state === "blocked" && look().animate) {
    el.child(div().id(`crest-pulse-${h.address}-${size}`).absolute().left(-2).top(-2).right(-2).bottom(-2).rounded(3)
      .border(2).border_color(t.input).loop("opacity", { from: 0.15, to: 1, period: 900 }));
  }
  return el;
}

// A state mark that reads without colour: ● working, ! needs you, ✓ done, ✕ error, ○ idle. Still unless look.animate.
export function pip(t, state, id) {
  const c = stateColor(t, state);
  const mark = { working: "●", blocked: "!", done: "✓", error: "✕", idle: "○" }[state] ?? "○";
  const el = div().id(id).size(14).flex_none().rounded(7).flex().items_center().justify_center()
    .when(state === "blocked", (e) => e.bg(c).text_color("#ffffff"))
    .when(state !== "blocked", (e) => e.text_color(c))
    .text_size(state === "working" ? 10 : 11).child(mark);
  if (look().animate && state === "blocked") return el.loop("opacity", { from: 0.45, to: 1, period: 900 });
  if (look().animate && state === "working") return el.loop("opacity", { from: 0.4, to: 1, period: 1100 });
  return el;
}

export function stateLabel(t, state) {
  return div().flex_none().text_size(12).text_color(stateColor(t, state)).child(STATE[state].label);
}

export const iconButton = (t, id, icon, tip, action, on = false) => div().id(id).size(28).flex_none().flex().items_center().justify_center()
  .rounded(3).cursor_pointer().border(2).border_color(on ? t.input : "#00000000").text_color(on ? t.foreground : t.muted)
  .hover((s) => s.bg(t.hover).text_color(t.foreground))
  .tooltip(tip).on_mouse_down("left", stop).on_click(action)
  .child(svg(icon).size(14));

export const tag = (t, text, color) => div().flex_none().px(4).rounded(2).border(1).border_color(color ?? t.border)
  .text_size(12).text_color(color ?? t.dim).child(text);

export const hstack = () => h_flex().items_center();

// A remote session's badge: "⇄ my-server" in that machine's colour. `what` "ssh": a plain ssh client in a local terminal.
export const machineTag = (t, name, what = "machine") => {
  const c = what === "ssh" ? t.muted : machineColor(name);
  return div().flex_none().px(4).rounded(2).border(1).border_color(c).bg(`${c}22`).text_size(12).text_color(c).child(`⇄ ${name}`);
};
