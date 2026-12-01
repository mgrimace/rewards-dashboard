function setPreview(preview, palette) {
  preview.style.setProperty("--preview-border", palette.border);
  preview.style.setProperty("--preview-accent", palette.accent);
  preview.style.setProperty("--preview-positive", palette.positive);
  preview.style.setProperty("--preview-negative", palette.negative);
  preview.style.setProperty("--preview-surface", palette.surface);
}

export function createThemeSelector(trigger, label, menu, themes, onSelect) {
  const wrapper = trigger.parentElement;
  const triggerPreview = trigger.querySelector(".theme-preview");
  let selectedIndex = 0;
  const options = themes.map((theme, index) => {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "theme-option";
    option.setAttribute("role", "option");
    option.tabIndex = -1;

    const preview = document.createElement("span");
    preview.className = "theme-preview";
    preview.setAttribute("aria-hidden", "true");
    for (const color of ["accent", "positive", "negative"]) {
      const dot = document.createElement("span");
      dot.className = `theme-preview-dot theme-preview-${color}`;
      preview.append(dot);
    }

    const name = document.createElement("span");
    name.textContent = theme.name;
    const check = document.createElement("span");
    check.className = "theme-option-check";
    check.setAttribute("aria-hidden", "true");
    check.textContent = "\u2713";
    option.append(preview, name, check);
    option.addEventListener("click", () => {
      onSelect(theme.id);
      close(true);
    });
    option.addEventListener("keydown", (event) => {
      let next = index;
      if (event.key === "ArrowDown") next = (index + 1) % options.length;
      else if (event.key === "ArrowUp") next = (index - 1 + options.length) % options.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = options.length - 1;
      else if (event.key === "Escape") {
        event.preventDefault();
        close(true);
        return;
      } else return;
      event.preventDefault();
      options[next].option.focus();
    });
    menu.append(option);
    return { option, preview };
  });

  function close(restoreFocus = false) {
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (restoreFocus) trigger.focus();
  }

  function open() {
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    options[selectedIndex].option.focus();
  }

  trigger.addEventListener("click", () => {
    if (menu.hidden) open();
    else close();
  });
  trigger.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      open();
    }
  });
  wrapper.addEventListener("focusout", (event) => {
    if (!wrapper.contains(event.relatedTarget)) close();
  });
  document.addEventListener("pointerdown", (event) => {
    if (!wrapper.contains(event.target)) close();
  });

  return {
    update(theme, mode) {
      selectedIndex = themes.findIndex((item) => item.id === theme.id);
      label.textContent = theme.name;
      trigger.setAttribute("aria-label", `Theme: ${theme.name}`);
      setPreview(triggerPreview, theme.palettes[mode]);
      options.forEach(({ option, preview }, index) => {
        option.setAttribute("aria-selected", String(index === selectedIndex));
        setPreview(preview, themes[index].palettes[mode]);
      });
    },
  };
}
