'use strict';
const { Plugin, PluginSettingTab, Setting, Notice } = require('obsidian');

const TOOLBAR_BTN_CLASS = 'excalidraw-apple-ruler-toolbar-btn';

const DEFAULT_SETTINGS = {
  unit: "cm",
  angleSnapIncrement: 15,
  edgeSnapDistance: 26,
  rulerThickness: 68,
  penOnlyDraw: false,
  showLiveLength: true,
  showAngleDial: true,
  showInExcalidrawToolbar: true,
  roughnessMode: "architect"
};

function createRulerSvgIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  [
    'M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z',
    'm14.5 12.5 2-2',
    'm11.5 9.5 2-2',
    'm8.5 6.5 2-2',
    'm17.5 15.5 2-2'
  ].forEach((d) => {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  });
  return svg;
}

class ExcalidrawAppleRulerPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    this.toolbarObservers = new Map();

    this.addRibbonIcon('ruler', 'Toggle Excalidraw ruler', () => {
      this.toggleRuler();
    });

    this.addCommand({
      id: 'toggle-excalidraw-ruler',
      name: 'Toggle floating ruler on active Excalidraw canvas',
      callback: () => this.toggleRuler(),
    });

    this.registerEvent(
      this.app.workspace.on('active-leaf-change', (leaf) => {
        if (window.__excalidrawAppleRulerInstance && leaf?.view?.getViewType?.() !== 'excalidraw') {
          window.__excalidrawAppleRulerInstance.destroy();
          this.updateToolbarStates();
        }
        this.syncExcalidrawToolbars();
      })
    );

    this.registerEvent(
      this.app.workspace.on('layout-change', () => {
        this.syncExcalidrawToolbars();
      })
    );

    this.app.workspace.onLayoutReady(() => {
      this.syncExcalidrawToolbars();
    });

    this.addSettingTab(new AppleRulerSettingTab(this.app, this));
  }

  onunload() {
    if (window.__excalidrawAppleRulerInstance) {
      window.__excalidrawAppleRulerInstance.destroy();
    }
    this.removeAllToolbarButtons();
  }

  syncExcalidrawToolbars() {
    if (!this.settings.showInExcalidrawToolbar) return;
    const leaves = this.app.workspace.getLeavesOfType('excalidraw');
    for (const leaf of leaves) {
      const rootEl = leaf.view.containerEl;
      this.injectToolbarButton(rootEl, leaf);
      if (!this.toolbarObservers.has(rootEl)) {
        const obs = new MutationObserver(() => this.injectToolbarButton(rootEl, leaf));
        obs.observe(rootEl, { childList: true, subtree: true });
        this.toolbarObservers.set(rootEl, obs);
      }
    }
  }

  injectToolbarButton(rootEl, leaf) {
    if (!this.settings.showInExcalidrawToolbar) return;
    if (rootEl.querySelector('.' + TOOLBAR_BTN_CLASS)) {
      this.updateToolbarStates();
      return;
    }
    const freedrawInput = rootEl.querySelector(
      'input[data-testid="toolbar-freedraw"], [data-testid="toolbar-freedraw"]'
    );
    const freedrawAnchor =
      freedrawInput?.closest('label.ToolIcon, button.ToolIcon') ||
      rootEl.querySelector(
        'label.ToolIcon[title*="Freedraw"], label.ToolIcon[title*="Draw"], label.ToolIcon[title*="Disegn"]'
      );
    if (!freedrawAnchor) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ToolIcon ToolIcon_type_button ' + TOOLBAR_BTN_CLASS;
    btn.setAttribute('aria-label', 'Toggle floating ruler');
    btn.setAttribute('title', 'Toggle Apple Pencil ruler');
    const iconWrap = document.createElement('div');
    iconWrap.className = 'ToolIcon__icon';
    iconWrap.appendChild(createRulerSvgIcon());
    btn.appendChild(iconWrap);

    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      this.app.workspace.setActiveLeaf(leaf, { focus: true });
      this.toggleRuler(leaf);
    });

    freedrawAnchor.insertAdjacentElement('afterend', btn);
    this.updateToolbarStates();
  }

  updateToolbarStates() {
    const isOpen = Boolean(window.__excalidrawAppleRulerInstance);
    document.querySelectorAll('.' + TOOLBAR_BTN_CLASS).forEach((btn) => {
      btn.classList.toggle('is-active', isOpen);
      btn.setAttribute('aria-pressed', String(isOpen));
    });
  }

  removeAllToolbarButtons() {
    if (this.toolbarObservers) {
      for (const obs of this.toolbarObservers.values()) obs.disconnect();
      this.toolbarObservers.clear();
    }
    document.querySelectorAll('.' + TOOLBAR_BTN_CLASS).forEach((el) => el.remove());
  }

  toggleRuler(explicitLeaf) {
    if (window.__excalidrawAppleRulerInstance) {
      window.__excalidrawAppleRulerInstance.destroy();
      this.updateToolbarStates();
      new Notice('Ruler hidden');
      return;
    }

    const ea = window.ExcalidrawAutomate;
    const targetLeaf = explicitLeaf || this.app.workspace.getMostRecentLeaf();
    const activeView = targetLeaf?.view;
    if (!ea || !activeView || activeView.getViewType?.() !== 'excalidraw') {
      new Notice('Open an Excalidraw drawing first to use the ruler.');
      return;
    }

    ea.setView(activeView);
    const runtime = this.createRuntime(this.settings);
    const mounted = runtime.mountRuler(activeView, ea, () => this.updateToolbarStates());
    if (mounted) {
      this.updateToolbarStates();
      new Notice('Ruler active — drag with 1 finger, rotate with 2 fingers');
    }
  }

  createRuntime(userSettings) {
  const CONFIG = {
    unit: "cm",
    angleSnapIncrement: 15,
    angleSnapStrength: 3.5,
    edgeSnapDistance: 26,
    rulerThickness: 68,
    rulerOpacity: 0.86,
    penOnlyDraw: false,
    showLiveLength: true,
    showAngleDial: true,
    showInExcalidrawToolbar: true,
    inheritRoughness: false,
    roughnessValue: 0,
    rememberPosition: true,
    pxPerCm: 37.8,
    themePreference: "auto",
    storageKey: "excalidraw-apple-ruler-pose-v1"
  };

  const DEG_TO_RAD = Math.PI / 180;
  const RAD_TO_DEG = 180 / Math.PI;
  const RULER_LENGTH = 2600;
  const ANGLE_PRESETS = [0, 15, 30, 45, 60, 75, 90, -15, -30, -45];

  function normalizeAngle(deg) {
    const m = deg % 360;
    return m < 0 ? m + 360 : m;
  }

  function formatAngle(deg) {
    let d = Math.round(normalizeAngle(deg)) % 360;
    if (d > 180) d -= 360;
    return d === -180 ? 180 : d;
  }

  function snapAngle(rawDeg) {
    const inc = CONFIG.angleSnapIncrement;
    if (!inc) return { angle: rawDeg, snapped: false };
    const nearest = Math.round(rawDeg / inc) * inc;
    if (Math.abs(rawDeg - nearest) <= CONFIG.angleSnapStrength) {
      return { angle: nearest, snapped: true };
    }
    return { angle: rawDeg, snapped: false };
  }

  function formatLen(px) {
    if (CONFIG.unit === "px") return Math.round(px) + " px";
    if (CONFIG.unit === "in") return (px / (CONFIG.pxPerCm * 2.54)).toFixed(2) + " in";
    return (px / CONFIG.pxPerCm).toFixed(1) + " cm";
  }

  function mountRuler(targetView, excalidrawAutomate, onDestroyCallback) {
    const container =
      targetView?.contentEl?.querySelector(".excalidraw") ||
      targetView?.containerEl?.querySelector(".excalidraw") ||
      targetView?.contentEl ||
      document.querySelector(".workspace-leaf.mod-active .excalidraw");

    if (!container) {
      new Notice("Open an Excalidraw drawing first to activate the ruler.");
      return null;
    }

    const rect = container.getBoundingClientRect();
    let pose = { cx: rect.width / 2, cy: rect.height / 2, angleDeg: 0 };

    if (CONFIG.rememberPosition) {
      try {
        const saved = JSON.parse(localStorage.getItem(CONFIG.storageKey) || "null");
        if (saved && Number.isFinite(saved.cx) && Number.isFinite(saved.cy)) {
          pose.cx = Math.max(40, Math.min(rect.width - 40, saved.cx));
          pose.cy = Math.max(40, Math.min(rect.height - 40, saved.cy));
          pose.angleDeg = Number.isFinite(saved.angleDeg) ? saved.angleDeg : 0;
        }
      } catch (_) {}
    }

    const host = document.createElement("div");
    host.className = "excalidraw-apple-ruler-host";
    Object.assign(host.style, {
      position: "absolute",
      inset: "0",
      pointerEvents: "none",
      overflow: "hidden",
      zIndex: "45",
      touchAction: "none",
      userSelect: "none",
      webkitUserSelect: "none"
    });

    const previewSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    Object.assign(previewSvg.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
      overflow: "visible"
    });
    const previewLine = document.createElementNS("http://www.w3.org/2000/svg", "line");
    previewLine.setAttribute("stroke-linecap", "round");
    previewLine.style.display = "none";
    previewSvg.appendChild(previewLine);
    host.appendChild(previewSvg);

    const lengthLabel = document.createElement("div");
    lengthLabel.className = "excalidraw-apple-ruler-length";
    Object.assign(lengthLabel.style, {
      position: "absolute",
      display: "none",
      padding: "4px 9px",
      borderRadius: "6px",
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
      fontSize: "12px",
      fontWeight: "600",
      fontVariantNumeric: "tabular-nums",
      background: "rgba(15, 23, 42, 0.9)",
      color: "#f8fafc",
      boxShadow: "0 4px 12px rgba(0,0,0,0.18)",
      pointerEvents: "none",
      transform: "translate(-50%, -140%)",
      whiteSpace: "nowrap"
    });
    host.appendChild(lengthLabel);

    const assembly = document.createElement("div");
    assembly.className = "excalidraw-apple-ruler-assembly";
    Object.assign(assembly.style, {
      position: "absolute",
      left: "0",
      top: "0",
      width: RULER_LENGTH + "px",
      height: (CONFIG.rulerThickness + CONFIG.edgeSnapDistance * 2) + "px",
      transformOrigin: "50% 50%",
      pointerEvents: "none",
      touchAction: "none"
    });

    const isDarkTheme = () => {
      if (CONFIG.themePreference === "dark") return true;
      if (CONFIG.themePreference === "light") return false;
      try {
        const api = excalidrawAutomate?.getExcalidrawAPI?.();
        const st = api?.getAppState?.();
        if (st?.theme) return st.theme === "dark";
      } catch (_) {}
      return document.body.classList.contains("theme-dark");
    };

    function createEdgeZone(edge) {
      const zone = document.createElement("div");
      zone.dataset.edge = edge;
      zone.className = "excalidraw-apple-ruler-edge";
      Object.assign(zone.style, {
        position: "absolute",
        left: "0",
        right: "0",
        height: (CONFIG.edgeSnapDistance + 12) + "px",
        top: edge === "top" ? "0px" : "auto",
        bottom: edge === "bottom" ? "0px" : "auto",
        pointerEvents: "auto",
        touchAction: "none",
        cursor: "crosshair"
      });
      return zone;
    }

    const topEdgeZone = createEdgeZone("top");
    const bottomEdgeZone = createEdgeZone("bottom");

    const body = document.createElement("div");
    body.className = "excalidraw-apple-ruler-body";
    Object.assign(body.style, {
      position: "absolute",
      left: "0",
      right: "0",
      top: CONFIG.edgeSnapDistance + "px",
      height: CONFIG.rulerThickness + "px",
      pointerEvents: "auto",
      touchAction: "none",
      cursor: "grab",
      backdropFilter: "blur(10px)",
      webkitBackdropFilter: "blur(10px)",
      boxSizing: "border-box",
      overflow: "hidden"
    });

    const ticksCanvas = document.createElement("canvas");
    ticksCanvas.width = RULER_LENGTH;
    ticksCanvas.height = CONFIG.rulerThickness;
    Object.assign(ticksCanvas.style, {
      width: "100%",
      height: "100%",
      display: "block",
      pointerEvents: "none"
    });
    body.appendChild(ticksCanvas);

    // Clickable circular Apple Notes angle indicator
    const dial = document.createElement("button");
    dial.type = "button";
    dial.title = "Tap to choose an exact angle";
    dial.className = "excalidraw-apple-ruler-dial";
    Object.assign(dial.style, {
      position: "absolute",
      left: "50%",
      top: "50%",
      width: "46px",
      height: "46px",
      marginLeft: "-23px",
      marginTop: "-23px",
      padding: "0",
      borderRadius: "9999px",
      display: CONFIG.showAngleDial ? "flex" : "none",
      alignItems: "center",
      justifyContent: "center",
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
      fontSize: "12px",
      fontWeight: "600",
      fontVariantNumeric: "tabular-nums",
      pointerEvents: "auto",
      cursor: "pointer",
      transition: "background-color 140ms ease, color 140ms ease, border-color 140ms ease"
    });
    body.appendChild(dial);

    let anglePopover = null;
    function closeAnglePopover() {
      if (anglePopover) {
        anglePopover.remove();
        anglePopover = null;
      }
    }

    function toggleAnglePopover() {
      if (anglePopover) {
        closeAnglePopover();
        return;
      }
      const r = container.getBoundingClientRect();
      const pop = document.createElement("div");
      pop.className = "excalidraw-apple-ruler-angle-popover";
      const left = Math.max(132, Math.min(r.width - 132, pose.cx));
      const top =
        pose.cy > r.height * 0.58
          ? Math.max(20, pose.cy - CONFIG.rulerThickness / 2 - 190)
          : Math.min(r.height - 200, pose.cy + CONFIG.rulerThickness / 2 + 14);
      Object.assign(pop.style, {
        position: "absolute",
        left: (left - 124) + "px",
        top: top + "px",
        zIndex: "60",
        width: "248px",
        padding: "12px",
        borderRadius: "12px",
        background: isDarkTheme() ? "#1e293b" : "#ffffff",
        color: isDarkTheme() ? "#f8fafc" : "#0f172a",
        border: "1px solid rgba(148,163,184,0.4)",
        boxShadow: "0 12px 32px rgba(0,0,0,0.22)",
        pointerEvents: "auto"
      });
      pop.addEventListener("pointerdown", (e) => e.stopPropagation());

      const hdr = document.createElement("div");
      Object.assign(hdr.style, {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        fontSize: "12px",
        fontWeight: "600",
        marginBottom: "8px"
      });
      const titleSpan = document.createElement("span");
      titleSpan.textContent = "Select angle";
      const closeX = document.createElement("button");
      closeX.type = "button";
      closeX.textContent = "×";
      Object.assign(closeX.style, {
        width: "26px",
        height: "26px",
        border: "none",
        background: "transparent",
        color: "inherit",
        fontSize: "16px",
        cursor: "pointer"
      });
      closeX.addEventListener("click", closeAnglePopover);
      hdr.appendChild(titleSpan);
      hdr.appendChild(closeX);
      pop.appendChild(hdr);

      const grid = document.createElement("div");
      Object.assign(grid.style, {
        display: "grid",
        gridTemplateColumns: "repeat(5, 1fr)",
        gap: "4px",
        marginBottom: "8px"
      });
      const curDeg = formatAngle(pose.angleDeg);
      ANGLE_PRESETS.forEach((deg) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = deg + "°";
        const active = Math.abs(curDeg - deg) < 0.5;
        Object.assign(b.style, {
          minHeight: "32px",
          borderRadius: "6px",
          border: "1px solid rgba(148,163,184,0.35)",
          background: active ? "#2563eb" : isDarkTheme() ? "#0f172a" : "#f1f5f9",
          color: active ? "#ffffff" : "inherit",
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
          fontSize: "11px",
          cursor: "pointer"
        });
        b.addEventListener("click", () => {
          pose.angleDeg = deg;
          updatePose(true);
          closeAnglePopover();
        });
        grid.appendChild(b);
      });
      pop.appendChild(grid);

      const form = document.createElement("form");
      Object.assign(form.style, { display: "flex", gap: "6px" });
      const inp = document.createElement("input");
      inp.type = "number";
      inp.step = "0.5";
      inp.min = "-180";
      inp.max = "180";
      inp.value = String(curDeg);
      Object.assign(inp.style, {
        flex: "1",
        minHeight: "34px",
        padding: "0 8px",
        borderRadius: "6px",
        border: "1px solid rgba(148,163,184,0.45)",
        background: isDarkTheme() ? "#0f172a" : "#ffffff",
        color: "inherit",
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
        fontSize: "12px"
      });
      const applyBtn = document.createElement("button");
      applyBtn.type = "submit";
      applyBtn.textContent = "Apply";
      Object.assign(applyBtn.style, {
        minHeight: "34px",
        padding: "0 12px",
        borderRadius: "6px",
        border: "none",
        background: "#2563eb",
        color: "#ffffff",
        fontSize: "12px",
        fontWeight: "600",
        cursor: "pointer"
      });
      form.appendChild(inp);
      form.appendChild(applyBtn);
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const v = Number(inp.value.replace(",", "."));
        if (Number.isFinite(v)) {
          pose.angleDeg = Math.max(-180, Math.min(180, v));
          updatePose(true);
          closeAnglePopover();
        }
      });
      pop.appendChild(form);
      host.appendChild(pop);
      anglePopover = pop;
    }

    dial.addEventListener("pointerdown", (e) => e.stopPropagation());
    dial.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleAnglePopover();
    });

    const quickBar = document.createElement("div");
    quickBar.className = "excalidraw-apple-ruler-quickbar";
    Object.assign(quickBar.style, {
      position: "absolute",
      top: "14px",
      right: "14px",
      display: "flex",
      gap: "6px",
      pointerEvents: "auto",
      zIndex: "50"
    });

    function makeMiniBtn(label, onClick) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      btn.className = "excalidraw-apple-ruler-btn";
      Object.assign(btn.style, {
        minHeight: "38px",
        padding: "0 12px",
        borderRadius: "8px",
        border: "1px solid rgba(148,163,184,0.35)",
        background: "rgba(255,255,255,0.92)",
        color: "#0f172a",
        fontSize: "12px",
        fontWeight: "600",
        cursor: "pointer",
        boxShadow: "0 2px 8px rgba(15,23,42,0.12)"
      });
      btn.addEventListener("pointerdown", (e) => e.stopPropagation());
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        onClick();
      });
      return btn;
    }

    quickBar.appendChild(
      makeMiniBtn("0°", () => {
        pose.angleDeg = 0;
        closeAnglePopover();
        updatePose(true);
      })
    );
    quickBar.appendChild(
      makeMiniBtn("Center", () => {
        const r = container.getBoundingClientRect();
        pose.cx = r.width / 2;
        pose.cy = r.height / 2;
        updatePose(false);
      })
    );
    quickBar.appendChild(
      makeMiniBtn("Close", () => {
        destroy();
      })
    );

    assembly.appendChild(topEdgeZone);
    assembly.appendChild(bottomEdgeZone);
    assembly.appendChild(body);
    host.appendChild(assembly);
    host.appendChild(quickBar);

    function drawTicks() {
      const dark = isDarkTheme();
      const ctx = ticksCanvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, RULER_LENGTH, CONFIG.rulerThickness);

      body.style.background = dark
        ? "rgba(30, 41, 59, " + CONFIG.rulerOpacity + ")"
        : "rgba(248, 250, 252, " + CONFIG.rulerOpacity + ")";
      body.style.borderTop = dark
        ? "1.5px solid rgba(148, 163, 184, 0.65)"
        : "1.5px solid rgba(71, 85, 105, 0.55)";
      body.style.borderBottom = dark
        ? "1.5px solid rgba(148, 163, 184, 0.65)"
        : "1.5px solid rgba(71, 85, 105, 0.55)";
      body.style.boxShadow = dark
        ? "0 8px 24px rgba(0, 0, 0, 0.42)"
        : "0 8px 24px rgba(15, 23, 42, 0.14)";

      const tickMajor = dark ? "rgba(226, 232, 240, 0.85)" : "rgba(30, 41, 59, 0.78)";
      const tickMinor = dark ? "rgba(148, 163, 184, 0.45)" : "rgba(100, 116, 139, 0.45)";

      const stepPx =
        CONFIG.unit === "in"
          ? (CONFIG.pxPerCm * 2.54) / 8
          : CONFIG.unit === "px"
          ? 10
          : CONFIG.pxPerCm / 10;
      const majorEvery = CONFIG.unit === "in" ? 8 : 10;
      const midEvery = CONFIG.unit === "in" ? 4 : 5;

      const center = RULER_LENGTH / 2;
      const maxSteps = Math.floor(center / stepPx);

      for (let i = -maxSteps; i <= maxSteps; i++) {
        const x = center + i * stepPx;
        const absI = Math.abs(i);
        const isMajor = absI % majorEvery === 0;
        const isMid = !isMajor && absI % midEvery === 0;
        const h = isMajor ? 15 : isMid ? 10 : 6;

        ctx.strokeStyle = isMajor ? tickMajor : tickMinor;
        ctx.lineWidth = isMajor ? 1.25 : 0.9;

        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(x, CONFIG.rulerThickness);
        ctx.lineTo(x, CONFIG.rulerThickness - h);
        ctx.stroke();
      }
    }

    function updatePose(snapped) {
      const totalH = CONFIG.rulerThickness + CONFIG.edgeSnapDistance * 2;
      assembly.style.transform =
        "translate(" +
        (pose.cx - RULER_LENGTH / 2) +
        "px, " +
        (pose.cy - totalH / 2) +
        "px) rotate(" +
        pose.angleDeg +
        "deg)";

      const dark = isDarkTheme();
      dial.textContent = formatAngle(pose.angleDeg) + "°";
      dial.style.transform = "rotate(" + -pose.angleDeg + "deg)";
      if (snapped) {
        dial.style.background = "#2563eb";
        dial.style.color = "#ffffff";
        dial.style.border = "1.5px solid #1d4ed8";
      } else {
        dial.style.background = dark ? "rgba(15, 23, 42, 0.85)" : "rgba(255, 255, 255, 0.92)";
        dial.style.color = dark ? "#f8fafc" : "#0f172a";
        dial.style.border = dark
          ? "1px solid rgba(148, 163, 184, 0.4)"
          : "1px solid rgba(148, 163, 184, 0.55)";
      }

      if (CONFIG.rememberPosition) {
        try {
          localStorage.setItem(CONFIG.storageKey, JSON.stringify(pose));
        } catch (_) {}
      }
    }

    function clientToLocalHost(clientX, clientY) {
      const r = container.getBoundingClientRect();
      return { x: clientX - r.left, y: clientY - r.top };
    }

    function projectToEdge(hostPt, edge, strokeWidth) {
      const dx = hostPt.x - pose.cx;
      const dy = hostPt.y - pose.cy;
      const rad = -pose.angleDeg * DEG_TO_RAD;
      const along = dx * Math.cos(rad) - dy * Math.sin(rad);
      const halfH = CONFIG.rulerThickness / 2;
      const offset = strokeWidth * 0.5 + 0.5;
      const perp = edge === "top" ? -(halfH + offset) : halfH + offset;
      const invRad = pose.angleDeg * DEG_TO_RAD;
      return {
        x: pose.cx + along * Math.cos(invRad) - perp * Math.sin(invRad),
        y: pose.cy + along * Math.sin(invRad) + perp * Math.cos(invRad)
      };
    }

    function hostToExcalidrawScene(hostPt) {
      const api = excalidrawAutomate.getExcalidrawAPI();
      const appState = api.getAppState();
      const rectNow = container.getBoundingClientRect();
      const zoom = appState.zoom?.value || 1;
      const clientX = rectNow.left + hostPt.x;
      const clientY = rectNow.top + hostPt.y;
      const offsetLeft = typeof appState.offsetLeft === "number" ? appState.offsetLeft : rectNow.left;
      const offsetTop = typeof appState.offsetTop === "number" ? appState.offsetTop : rectNow.top;
      return {
        x: (clientX - offsetLeft) / zoom - (appState.scrollX || 0),
        y: (clientY - offsetTop) / zoom - (appState.scrollY || 0)
      };
    }

    const activeTouches = new Map();
    let gestureStart = null;

    // Capture-phase pinch-zoom blocker on Excalidraw container while rotating with 2 fingers
    function blockContainerTouch(e) {
      if (activeTouches.size > 0) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }
    function blockContainerWheel(e) {
      if (activeTouches.size > 0 && e.ctrlKey) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }
    container.addEventListener("touchstart", blockContainerTouch, { capture: true, passive: false });
    container.addEventListener("touchmove", blockContainerTouch, { capture: true, passive: false });
    container.addEventListener("gesturestart", blockContainerTouch, { capture: true, passive: false });
    container.addEventListener("gesturechange", blockContainerTouch, { capture: true, passive: false });
    container.addEventListener("gestureend", blockContainerTouch, { capture: true, passive: false });
    container.addEventListener("wheel", blockContainerWheel, { capture: true, passive: false });

    function blockNativeZoom(el) {
      const stop = (e) => {
        e.preventDefault();
        e.stopPropagation();
      };
      el.addEventListener("touchstart", stop, { passive: false });
      el.addEventListener("touchmove", stop, { passive: false });
      el.addEventListener("gesturestart", stop, { passive: false });
      el.addEventListener("gesturechange", stop, { passive: false });
      el.addEventListener("gestureend", stop, { passive: false });
    }

    function snapshotGesture() {
      const pts = Array.from(activeTouches.values());
      if (pts.length === 1) {
        gestureStart = { mode: "drag", startPt: { ...pts[0] }, startPose: { ...pose } };
      } else if (pts.length >= 2) {
        const p1 = pts[0];
        const p2 = pts[1];
        gestureStart = {
          mode: "rotate",
          mid: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
          angle: Math.atan2(p2.y - p1.y, p2.x - p1.x) * RAD_TO_DEG,
          startPose: { ...pose }
        };
      } else {
        gestureStart = null;
      }
    }

    let activeStroke = null;

    function canDrawWithPointer(e) {
      if (e.pointerType === "pen") return true;
      if (CONFIG.penOnlyDraw) return false;
      return e.pointerType === "mouse";
    }

    function startRulerStroke(e, edge) {
      e.stopPropagation();
      e.preventDefault();
      closeAnglePopover();
      e.currentTarget.setPointerCapture(e.pointerId);

      const api = excalidrawAutomate?.getExcalidrawAPI?.();
      const appState = api?.getAppState?.() || {};
      const strokeColor = appState.currentItemStrokeColor || (isDarkTheme() ? "#f8fafc" : "#1e1e1e");
      const strokeWidth = appState.currentItemStrokeWidth || 2;
      const zoom = appState.zoom?.value || 1;
      const visualWidth = Math.max(1.5, strokeWidth * zoom);

      const hostPt = clientToLocalHost(e.clientX, e.clientY);
      const startPt = projectToEdge(hostPt, edge, visualWidth);

      activeStroke = {
        pointerId: e.pointerId,
        edge,
        startPt,
        endPt: startPt,
        strokeColor,
        strokeWidth,
        strokeStyle: appState.currentItemStrokeStyle || "solid",
        opacity: appState.currentItemOpacity ?? 100,
        roughness: CONFIG.inheritRoughness
          ? appState.currentItemRoughness ?? 1
          : CONFIG.roughnessValue,
        visualWidth
      };

      previewLine.setAttribute("x1", String(startPt.x));
      previewLine.setAttribute("y1", String(startPt.y));
      previewLine.setAttribute("x2", String(startPt.x));
      previewLine.setAttribute("y2", String(startPt.y));
      previewLine.setAttribute("stroke", strokeColor);
      previewLine.setAttribute("stroke-width", String(visualWidth));
      previewLine.setAttribute("stroke-opacity", String(activeStroke.opacity / 100));
      previewLine.style.display = "block";
    }

    function moveRulerStroke(e) {
      if (!activeStroke || e.pointerId !== activeStroke.pointerId) return;
      e.stopPropagation();
      e.preventDefault();

      const hostPt = clientToLocalHost(e.clientX, e.clientY);
      const projected = projectToEdge(hostPt, activeStroke.edge, activeStroke.visualWidth);
      activeStroke.endPt = projected;

      previewLine.setAttribute("x2", String(projected.x));
      previewLine.setAttribute("y2", String(projected.y));

      if (CONFIG.showLiveLength) {
        const dist = Math.hypot(
          projected.x - activeStroke.startPt.x,
          projected.y - activeStroke.startPt.y
        );
        lengthLabel.textContent = formatLen(dist);
        lengthLabel.style.left = projected.x + "px";
        lengthLabel.style.top = projected.y + "px";
        lengthLabel.style.display = dist > 6 ? "block" : "none";
      }
    }

    async function finishRulerStroke(e) {
      if (!activeStroke || e.pointerId !== activeStroke.pointerId) return;
      e.stopPropagation();
      const finished = activeStroke;
      activeStroke = null;
      previewLine.style.display = "none";
      lengthLabel.style.display = "none";

      const dist = Math.hypot(
        finished.endPt.x - finished.startPt.x,
        finished.endPt.y - finished.startPt.y
      );
      if (dist < 3) return;

      try {
        const sceneStart = hostToExcalidrawScene(finished.startPt);
        const sceneEnd = hostToExcalidrawScene(finished.endPt);

        excalidrawAutomate.reset();
        excalidrawAutomate.setView(targetView);
        excalidrawAutomate.style.strokeColor = finished.strokeColor;
        excalidrawAutomate.style.strokeWidth = finished.strokeWidth;
        excalidrawAutomate.style.strokeStyle = finished.strokeStyle;
        excalidrawAutomate.style.roughness = finished.roughness;
        excalidrawAutomate.style.opacity = finished.opacity;

        excalidrawAutomate.addLine([
          [sceneStart.x, sceneStart.y],
          [sceneEnd.x, sceneEnd.y]
        ]);
        await excalidrawAutomate.addElementsToView(false, false, false, false);
      } catch (err) {
        new Notice("Could not add line to Excalidraw view.");
      }
    }

    function handleTouchMove(e) {
      e.stopPropagation();
      e.preventDefault();
      activeTouches.set(e.pointerId, clientToLocalHost(e.clientX, e.clientY));
      if (!gestureStart) return;

      const pts = Array.from(activeTouches.values());
      if (gestureStart.mode === "drag" && pts.length === 1) {
        pose.cx = gestureStart.startPose.cx + (pts[0].x - gestureStart.startPt.x);
        pose.cy = gestureStart.startPose.cy + (pts[0].y - gestureStart.startPt.y);
        updatePose(false);
      } else if (gestureStart.mode === "rotate" && pts.length >= 2) {
        const midNow = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        const angleNow = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * RAD_TO_DEG;
        const rawAngle = gestureStart.startPose.angleDeg + (angleNow - gestureStart.angle);
        const snapped = snapAngle(rawAngle);
        pose.cx = gestureStart.startPose.cx + (midNow.x - gestureStart.mid.x);
        pose.cy = gestureStart.startPose.cy + (midNow.y - gestureStart.mid.y);
        pose.angleDeg = snapped.angle;
        updatePose(snapped.snapped);
      }
    }

    [topEdgeZone, bottomEdgeZone].forEach((zone) => {
      blockNativeZoom(zone);
      const edge = zone.dataset.edge;
      zone.addEventListener("pointerdown", (e) => {
        if (canDrawWithPointer(e)) {
          startRulerStroke(e, edge);
          return;
        }
        if (e.pointerType === "touch") {
          e.stopPropagation();
          e.preventDefault();
          closeAnglePopover();
          zone.setPointerCapture(e.pointerId);
          activeTouches.set(e.pointerId, clientToLocalHost(e.clientX, e.clientY));
          snapshotGesture();
        }
      });
      zone.addEventListener("pointermove", (e) => {
        if (activeStroke && e.pointerId === activeStroke.pointerId) {
          moveRulerStroke(e);
        } else if (activeTouches.has(e.pointerId)) {
          handleTouchMove(e);
        }
      });
      zone.addEventListener("pointerup", (e) => {
        if (activeStroke && e.pointerId === activeStroke.pointerId) {
          finishRulerStroke(e);
        } else if (activeTouches.has(e.pointerId)) {
          activeTouches.delete(e.pointerId);
          snapshotGesture();
        }
      });
      zone.addEventListener("pointercancel", (e) => {
        if (activeStroke && e.pointerId === activeStroke.pointerId) {
          activeStroke = null;
          previewLine.style.display = "none";
          lengthLabel.style.display = "none";
        }
        if (activeTouches.has(e.pointerId)) {
          activeTouches.delete(e.pointerId);
          snapshotGesture();
        }
      });
    });

    blockNativeZoom(body);
    body.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "pen") {
        const hostPt = clientToLocalHost(e.clientX, e.clientY);
        const dx = hostPt.x - pose.cx;
        const dy = hostPt.y - pose.cy;
        const rad = -pose.angleDeg * DEG_TO_RAD;
        const perp = dx * Math.sin(rad) + dy * Math.cos(rad);
        const edge = perp <= 0 ? "top" : "bottom";
        if (Math.abs(perp) >= CONFIG.rulerThickness / 2 - 18) {
          startRulerStroke(e, edge);
          return;
        }
        e.stopPropagation();
        e.preventDefault();
        return;
      }

      e.stopPropagation();
      e.preventDefault();
      closeAnglePopover();
      body.setPointerCapture(e.pointerId);
      activeTouches.set(e.pointerId, clientToLocalHost(e.clientX, e.clientY));
      snapshotGesture();
    });

    body.addEventListener("pointermove", (e) => {
      if (activeStroke && e.pointerId === activeStroke.pointerId) {
        moveRulerStroke(e);
        return;
      }
      if (activeTouches.has(e.pointerId)) {
        handleTouchMove(e);
      }
    });

    body.addEventListener("pointerup", (e) => {
      if (activeStroke && e.pointerId === activeStroke.pointerId) {
        finishRulerStroke(e);
        return;
      }
      if (activeTouches.has(e.pointerId)) {
        activeTouches.delete(e.pointerId);
        snapshotGesture();
      }
    });

    body.addEventListener("pointercancel", (e) => {
      activeTouches.delete(e.pointerId);
      snapshotGesture();
    });

    body.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        const delta = e.deltaY > 0 ? 2 : -2;
        const snapped = snapAngle(pose.angleDeg + delta);
        pose.angleDeg = snapped.angle;
        updatePose(snapped.snapped);
      },
      { passive: false }
    );

    if (getComputedStyle(container).position === "static") {
      container.style.position = "relative";
    }
    container.appendChild(host);
    drawTicks();
    updatePose(false);

    function destroy() {
      closeAnglePopover();
      container.removeEventListener("touchstart", blockContainerTouch, true);
      container.removeEventListener("touchmove", blockContainerTouch, true);
      container.removeEventListener("gesturestart", blockContainerTouch, true);
      container.removeEventListener("gesturechange", blockContainerTouch, true);
      container.removeEventListener("gestureend", blockContainerTouch, true);
      container.removeEventListener("wheel", blockContainerWheel, true);
      host.remove();
      if (window.__excalidrawAppleRulerInstance === instance) {
        window.__excalidrawAppleRulerInstance = null;
      }
      if (typeof onDestroyCallback === "function") {
        onDestroyCallback();
      }
    }

    const instance = { host, destroy, redraw: drawTicks };
    window.__excalidrawAppleRulerInstance = instance;
    return instance;
  }
    CONFIG.unit = userSettings.unit;
    CONFIG.angleSnapIncrement = Number(userSettings.angleSnapIncrement);
    CONFIG.edgeSnapDistance = Number(userSettings.edgeSnapDistance);
    CONFIG.rulerThickness = Number(userSettings.rulerThickness);
    CONFIG.penOnlyDraw = Boolean(userSettings.penOnlyDraw);
    CONFIG.showLiveLength = Boolean(userSettings.showLiveLength);
    CONFIG.showAngleDial = Boolean(userSettings.showAngleDial);
    CONFIG.showInExcalidrawToolbar = Boolean(userSettings.showInExcalidrawToolbar);
    return { mountRuler };
  }
}

class AppleRulerSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl).setName('Ruler appearance and snapping').setHeading();

    new Setting(containerEl)
      .setName('Show ruler button next to Pen in Excalidraw toolbar')
      .setDesc('Dock a quick toggle button beside the Freedraw Pen tool.')
      .addToggle((t) =>
        t.setValue(this.plugin.settings.showInExcalidrawToolbar).onChange(async (v) => {
          this.plugin.settings.showInExcalidrawToolbar = v;
          await this.plugin.saveData(this.plugin.settings);
          if (v) this.plugin.syncExcalidrawToolbars();
          else this.plugin.removeAllToolbarButtons();
        })
      );

    new Setting(containerEl)
      .setName('Measurement unit')
      .setDesc('Scale used for tick marks and live line length readouts.')
      .addDropdown((d) =>
        d
          .addOption('cm', 'Centimeters (cm)')
          .addOption('in', 'Inches (in)')
          .addOption('px', 'Pixels (px)')
          .setValue(this.plugin.settings.unit)
          .onChange(async (v) => {
            this.plugin.settings.unit = v;
            await this.plugin.saveData(this.plugin.settings);
          })
      );

    new Setting(containerEl)
      .setName('Magnetic angle snap')
      .setDesc('Snap to crisp angle increments while rotating with two fingers.')
      .addDropdown((d) =>
        d
          .addOption('0', 'Off')
          .addOption('5', 'Every 5°')
          .addOption('15', 'Every 15°')
          .addOption('45', 'Every 45°')
          .setValue(String(this.plugin.settings.angleSnapIncrement))
          .onChange(async (v) => {
            this.plugin.settings.angleSnapIncrement = Number(v);
            await this.plugin.saveData(this.plugin.settings);
          })
      );

    new Setting(containerEl)
      .setName('Draw with Apple Pencil only')
      .setDesc('Ignore finger strokes near the ruler on iPad so multi-touch only moves and rotates.')
      .addToggle((t) =>
        t.setValue(this.plugin.settings.penOnlyDraw).onChange(async (v) => {
          this.plugin.settings.penOnlyDraw = v;
          await this.plugin.saveData(this.plugin.settings);
        })
      );
  }
}

module.exports = ExcalidrawAppleRulerPlugin;
