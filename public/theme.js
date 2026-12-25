// Follows the device unless a theme was chosen by hand. Loaded in <head> so the page never flashes.
(() => {
  const KEY = "onthisday.theme", device = matchMedia("(prefers-color-scheme: light)");
  const NAMES = { auto: "same as device", light: "light", dark: "dark" };
  let choice = "auto";
  try { choice = localStorage.getItem(KEY) || "auto"; } catch {}
  if (!NAMES[choice]) choice = "auto";
  function apply() {
    const theme = choice === "auto" ? (device.matches ? "light" : "dark") : choice;
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#ffffff" : "#0f0f0f");
    const button = document.querySelector("#themeBtn");
    if (button) button.title = button.ariaLabel = `Theme: ${NAMES[choice]}`;
  }
  apply();
  device.addEventListener("change", apply);
  addEventListener("DOMContentLoaded", () => {
    apply();
    document.querySelector("#themeBtn")?.addEventListener("click", () => {
      choice = { auto: "light", light: "dark", dark: "auto" }[choice];
      try { localStorage.setItem(KEY, choice); } catch {}
      apply();
    });
  });
})();
