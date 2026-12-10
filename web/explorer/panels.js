const panelNames = ["controls", "insights"];

export function createPanels() {
  const narrow = matchMedia("(max-width: 980px)");
  const root = document.querySelector("#workstation");
  const map = root.querySelector(".map-workspace");
  const shade = root.querySelector("#drawer-shade");
  const desktop = {controls: true, insights: true};
  let drawer;
  const elements = Object.fromEntries(panelNames.map(name => [name, {
    panel: document.querySelector("#" + name + "-panel"),
    toggle: document.querySelector("#toggle-" + name),
    close: document.querySelector("#close-" + name),
  }]));

  function isOpen(name) {
    return narrow.matches ? drawer === name : desktop[name];
  }

  function render() {
    for (const name of panelNames) {
      const {panel, toggle} = elements[name];
      const open = isOpen(name);
      root.classList.toggle(name === "controls" ? "filters-closed" : "insights-closed", !open);
      panel.inert = !open;
      toggle.setAttribute("aria-expanded", String(open));
    }
    const showingDrawer = narrow.matches && Boolean(drawer);
    shade.hidden = !showingDrawer;
    map.inert = showingDrawer;
  }

  function set(name, open, focus = false) {
    if (narrow.matches) drawer = open ? name : undefined;
    else desktop[name] = open;
    render();
    if (focus) elements[name][open ? "close" : "toggle"].focus({preventScroll: true});
  }

  for (const name of panelNames) {
    const {toggle, close} = elements[name];
    toggle.addEventListener("click", () => set(name, !isOpen(name), narrow.matches));
    close.addEventListener("click", () => set(name, false, true));
  }
  shade.addEventListener("click", () => { if (drawer) set(drawer, false, true); });
  narrow.addEventListener("change", () => {
    drawer = undefined;
    render();
  });
  render();

  return {
    open(name) { set(name, true); },
    dismissDrawer() {
      if (!narrow.matches || !drawer) return false;
      set(drawer, false, true);
      return true;
    },
  };
}
