// The command window: opens over the app for an agent that needs you (blocked). It shows why (its own report), the
// bottom of its real screen (the question or permission prompt, via `hc read`) and a row of actions. It never answers
// for the agent: Respond / Peek / Zoom take you to the terminal, where you answer.
//   ←/→ or ↑/↓ or Tab: choose · Enter/Space: do it · 1–5: do that one · Esc: close
// Open it with openOverlay({ mod: "crewdesk", kind: "dialog", width: 500, height: 340, frame: "none",
// props: { part: "command", address } }), or with no props (keys.json "mod.open:crewdesk"): the next agent that needs you.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, run, openOverlay, closeOverlay, hc, notify } from "herdr";
import { crew, ago, STATE } from "./model.js";
import { crest, stop } from "./ui.js";
import { tr, look } from "./theme.js";

export function openCommand(address) {
  openOverlay({ mod: "crewdesk", kind: "dialog", width: 500, height: 340, frame: "none", props: { part: "command", address } });
}

const go = (h) => (h.pane ? run("pane.focus", { pane: h.pane }) : run("agent.focus", { terminal: h.address }));

// an agent, or a sub-agent without a pane shown like one: its parent's role and look, its own name and report
function resolve(address) {
  const hs = crew();
  const h = hs.find((x) => x.address === address);
  if (h) return h;
  for (const p of hs) {
    const k = p.kids.find((x) => x.address === address);
    if (k) return { ...p, ...k, a: { ...p.a, pinned: false, focused: false }, pane: null, kids: [], familiarOf: p.name,
      quest: k.quest || tr("{name}'s sub-agent", { name: p.name }), urgency: 0 };
  }
  return null;
}

function commands(h) {
  const list = [
    { label: "Respond", hint: "Go to its terminal and answer there", act: () => go(h) },
    { label: "Peek", hint: "Answer in a window over this tab", act: () => run("terminal.peek", { terminal: h.address }) },
  ];
  if (h.pane) list.push({ label: "Zoom", hint: "Go to it, full size", act: () => { go(h); run("pane.zoom", { pane: h.pane }); } });
  if (!h.familiarOf) {
    list.push({ label: h.a.pinned ? "Unpin" : "Pin", hint: h.a.pinned ? "Let it sort normally again" : "Keep it at the top of the agent lists",
      act: () => run("terminal.pin", { terminal: h.address, pinned: !h.a.pinned }) });
  }
  list.push({ label: "Later", hint: "Close this window; it keeps waiting", act: () => {} });
  return list;
}

// the agent's own reason, worded by its kind ("answer: Which color…?" → "asks: Which color…?")
export function reasonText(h) {
  const msg = String(h.skill ?? "").replace(/^answer:\s*/i, "");
  if (!msg) return tr("{name} needs you.", { name: h.name });
  if (h.ask === "question") return `${h.name} asks: ${msg}`;
  if (h.ask === "permission") return `${h.name} needs permission: ${msg}`;
  return `${h.name}: ${msg}`;
}

// the bottom of the screen, without blank lines and rules, right-trimmed
function tail(text, n = 9) {
  return String(text ?? "").split(/\r?\n/).map((l) => l.replace(/\s+$/, ""))
    .filter((l) => l.trim() && !/^[\s─━═\-_]{8,}$/.test(l)).slice(-n);
}

export function commandInit(view, cx) {
  view.sel = 0;
  view.fh = cx.focus_handle();
  view.fh.focus();
  // opened with no address (mod.open:crewdesk, e.g. Ctrl+Shift+A): the first agent that needs you
  view.address = props()?.address ?? crew().flatMap((h) => [h, ...h.kids]).find((h) => h.state === "blocked")?.address ?? null;
  const address = view.address;
  if (!address) return;
  cx.spawn(async (cx) => {
    try {
      const r = await hc(["read", address, "--lines", "0"]);
      view.screen = r.code === 0 ? tail(r.stdout) : null;
    } catch { view.screen = null; }
    cx.notify();
  });
}

function choose(view, h, i) {
  const c = commands(h)[i];
  closeOverlay(props().overlay);
  c?.act();
}

export function commandWindow(view, t) {
  const address = view.address ?? props()?.address;
  const h = resolve(address);
  const close = () => closeOverlay(props().overlay);
  if (!view.fh?.is_focused()) view.fh?.focus();

  const cl = look().card !== "framed";     // plain dialog unless the theme asks for framed windows (then a menu hand too)
  const shell = (inner) => v_flex().id("cmd-root").size_full().track_focus(view.fh).rounded(cl ? 8 : 4).bg(cl ? t.border : "#04061a").p(1)
    .on_key_down((e, cx) => {
      const n = h && h.state === "blocked" ? commands(h).length : 0;
      const k = e.key;
      if (k === "escape") { close(); return; }
      if (!n) { if (k === "enter" || k === "space") close(); return; }
      if (k === "right" || k === "down" || (k === "tab" && !e.modifiers.shift)) view.sel = (view.sel + 1) % n;
      else if (k === "left" || k === "up" || k === "tab") view.sel = (view.sel + n - 1) % n;
      else if (k === "enter" || k === "space") { choose(view, h, view.sel); return; }
      else if (/^[1-9]$/.test(k) && Number(k) <= n) { choose(view, h, Number(k) - 1); return; }
      else return;
      cx.stop_propagation();
      cx.notify();
    })
    .child(v_flex().size_full().rounded(cl ? 7 : 3).border(cl ? 0 : 2).border_color(t.input).bg(t.popover).p(12).gap(8).child(inner));

  if (!h || h.state !== "blocked") {
    const who = h?.name ?? tr("That agent");
    return shell(v_flex().size_full().items_center().justify_center().gap(10)
      .child(div().text_size(12).text_color(t.foreground).child(h ? tr("{who} no longer needs you ({state}).", { who, state: STATE[h.state].label })
        : tr("{who} has stopped.", { who })))
      .child(div().id("cmd-close").px(10).py(4).rounded(3).border(2).border_color(t.input).text_size(12).text_color(t.input)
        .cursor_pointer().on_click(close).child(cl ? "Close" : "▶ Close")));
  }

  const cmds = commands(h);
  if (view.sel >= cmds.length) view.sel = 0;
  const screen = view.screen;
  return shell(v_flex().size_full().gap(8)
    // who
    .child(h_flex().gap(10).items_center()
      .child(crest(t, h, 36))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().gap(8).items_center()
          .child(div().text_size(12).text_color(t.foreground).child(h.name))
          .child(div().text_size(12).text_color(h.role.color).child(h.familiarOf ? tr("{name}'s sub-agent", { name: h.familiarOf }) : h.role.name))
          .child(div().flex_1())
          .child(div().text_size(12).text_color(t.dim).child([h.machine, h.since != null ? `waiting ${ago(h.since)}` : null].filter(Boolean).join(" · "))))
        .child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child(h.quest || h.a.space_name || h.a.program?.name || ""))))
    // why
    .child(h_flex().gap(8).items_center().px(8).py(4).rounded(3).bg("#f2c94c1f").border(1).border_color("#f2c94c66")
      .child(div().text_size(12).text_color(t.input).child("!"))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground)
        .child(reasonText(h))))
    // what it shows
    .child(v_flex().id("cmd-screen").flex_1().min_h(0).overflow_hidden().rounded(3).bg(t.background).border(1).border_color(t.border).px(8).py(6)
      .font_family("JetBrains Mono").text_size(11).text_color(t.muted)
      .when(screen === undefined, (el) => el.child(div().text_color(t.dim).child("Reading its screen…")))
      .when(screen === null, (el) => el.child(div().text_color(t.dim).child("Couldn't read its screen. Respond or Peek to see it.")))
      .when(Array.isArray(screen), (el) => el.children(screen.map((l, i) => div().whitespace_nowrap().overflow_hidden().child(l || " ")))))
    // the command row
    .child(h_flex().gap(4).items_center()
      .children(cmds.map((c, i) => h_flex().id(`cmd-${i}`).h(26).px(8).gap(4).items_center().rounded(3).cursor_pointer()
        .border(2).border_color(i === view.sel ? t.input : "#00000000").bg(i === view.sel ? t.selected : "#00000000")
        .hover((s) => s.bg(t.hover))
        .on_mouse_down("left", stop)
        .on_click(() => choose(view, h, i))
        .when(!cl, (el) => el.child(div().w(10).text_size(12).text_color(t.input).child(i === view.sel ? "▶" : "")))
        .child(div().text_size(12).text_color(i === view.sel ? t.foreground : t.muted).child(c.label)))))
    .child(h_flex().gap(8)
      .child(div().flex_1().text_size(12).text_color(t.dim).child(cmds[view.sel]?.hint ?? ""))
      .child(div().text_size(12).text_color(t.dim).child("←→ choose · Enter · Esc"))));
}

// the next agent that needs you, in a given order (a theme's own list); cycles on repeat presses
export function nextWaiting(view, ordered) {
  // agents and their sub-agents, each where it sits in that order
  const waiting = ordered.flatMap((h) => [h, ...h.kids]).filter((h) => h.state === "blocked");
  if (!waiting.length) {
    notify({ title: tr("Nothing to answer"), body: tr("No agent needs you."), level: "info", timeout: 3000 });
    return;
  }
  view.attn = ((view.attn ?? -1) + 1) % waiting.length;
  openCommand(waiting[view.attn].address);
}
