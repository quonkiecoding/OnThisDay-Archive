// Search suggestions, recent searches and the "/" shortcut. Focus stays in the search box; arrows move the choice.
import { el, readLS, writeLS } from "./dom.js";
const KEY = "onthisday.recent.v1";

export function createSearch({ input, titles, open }) {
  const list = el("ul", { id: "suggest", role: "listbox", "aria-label": "Search suggestions", hidden: true });
  document.body.append(list);
  for (const [name, value] of [["role", "combobox"], ["aria-controls", "suggest"], ["aria-expanded", "false"], ["aria-autocomplete", "list"]])
    input.setAttribute(name, value);
  let choices = [], active = -1;
  const recent = () => { const all = readLS(KEY, []); return Array.isArray(all) ? all : []; };
  const keep = (text) => { if (text.trim()) writeLS(KEY, [text.trim(), ...recent().filter((t) => t !== text.trim())].slice(0, 8)); };
  const close = () => { list.hidden = true; active = -1; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); };
  function search(text) { input.value = text; keep(text); input.dispatchEvent(new Event("input")); close(); input.blur(); }
  function show() {
    const text = input.value.trim(), low = text.toLowerCase();
    choices = recent().filter((t) => !text || (t.toLowerCase().includes(low) && t !== text)).slice(0, text ? 3 : 8)
      .map((t) => ({ label: t, past: true, run: () => search(t) }));
    if (text) choices.push(...titles(text).map((v) => ({ label: v.title, run: () => { keep(text); close(); input.blur(); open(v); } })));
    active = -1;
    input.removeAttribute("aria-activedescendant");
    list.replaceChildren(...choices.map((c, i) => {
      const row = el("li", { id: `suggest-${i}`, role: "option", "aria-selected": "false", onclick: c.run },
        el("i", { textContent: c.past ? "↺" : "▶", "aria-hidden": "true" }), el("span", { textContent: c.label }));
      if (c.past) row.append(el("button", { type: "button", tabIndex: -1, textContent: "✕", "aria-label": `Forget ${c.label}`,
        onclick: (e) => { e.stopPropagation(); writeLS(KEY, recent().filter((t) => t !== c.label)); show(); } }));
      return row;
    }));
    list.hidden = !choices.length;
    input.setAttribute("aria-expanded", String(!list.hidden));
  }
  function move(by) {
    if (list.hidden) return show();
    active = (active + by + choices.length + 1 + 1) % (choices.length + 1) - 1; // -1 = back in the box
    [...list.children].forEach((row, i) => row.setAttribute("aria-selected", String(i === active)));
    if (active < 0) input.removeAttribute("aria-activedescendant");
    else { input.setAttribute("aria-activedescendant", `suggest-${active}`); list.children[active].scrollIntoView({ block: "nearest" }); }
  }
  input.addEventListener("focus", show);
  input.addEventListener("input", show);
  input.addEventListener("blur", close);
  list.addEventListener("pointerdown", (e) => e.preventDefault()); // keep focus in the box while choosing
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); move(e.key === "ArrowDown" ? 1 : -1); }
    else if (e.key === "Escape" && !list.hidden) { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "Delete" && choices[active]?.past) {
      e.preventDefault(); writeLS(KEY, recent().filter((t) => t !== choices[active].label)); show();
    }
  });
  input.form.onsubmit = (e) => {
    e.preventDefault();
    if (choices[active] && !list.hidden) return choices[active].run();
    keep(input.value); close(); input.blur();
  };
  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
    const at = document.activeElement;
    if (at?.matches("textarea, select, [contenteditable], input:not([type=checkbox]):not([type=radio])")) return;
    if (document.querySelector(".modal:not([hidden])")) return;
    e.preventDefault();
    document.body.classList.add("search-open"); // phones hide the box until then
    input.focus();
  });
}
