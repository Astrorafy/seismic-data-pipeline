const destinations = [
  ["home", "", "Home"], ["monitor", "monitor/", "Seismic Monitor"],
  ["explorer", "explorer/", "Earth Explorer"], ["analysis", "analysis/", "Seismic Analysis"],
  ["tectonics", "tectonics/", "Tectonics & Subsurface Exploration"], ["hazards", "hazards/", "Impact & Hazards"],
  ["lab", "lab/", "Scientific Laboratory"], ["methodology", "methodology/", "Data & Methodology"],
];
const host = document.querySelector("[data-site-nav]");
const root = new URL("./", import.meta.url);

function link(path, name) {
  const anchor = document.createElement("a");
  anchor.href = new URL(path, root);
  anchor.textContent = name;
  return anchor;
}

if (host) {
  const header = document.createElement("header");
  header.className = "global-header";
  const title = link("", "Global Seismic Observatory");
  title.className = "global-wordmark";
  const menu = document.createElement("button");
  menu.type = "button";
  menu.className = "global-menu";
  menu.textContent = "Menu";
  menu.setAttribute("aria-controls", "global-navigation");
  menu.setAttribute("aria-expanded", "false");
  const nav = document.createElement("nav");
  nav.id = "global-navigation";
  nav.setAttribute("aria-label", "Global navigation");
  for (const [id, path, name] of destinations) {
    const item = link(path, name);
    if (id === document.body.dataset.section) item.setAttribute("aria-current", "page");
    nav.append(item);
  }
  function setMenu(open) {
    menu.setAttribute("aria-expanded", String(open));
    host.classList.toggle("menu-open", open);
  }
  menu.addEventListener("click", () => setMenu(menu.getAttribute("aria-expanded") !== "true"));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && host.classList.contains("menu-open")) {
      setMenu(false);
      menu.focus();
    }
  });
  document.addEventListener("pointerdown", event => {
    if (!host.contains(event.target)) setMenu(false);
  });
  header.append(title, menu, nav);
  host.replaceChildren(header);
}
