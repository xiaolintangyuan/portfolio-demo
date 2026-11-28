(() => {
  "use strict";

  const DATA = window.MAP_DATA;
  const STORAGE_KEYS = {
    STARS: "kidzania_indoor_map_stars_v1",
    ANCHORS: "kidzania_indoor_map_gps_anchors_v1",
    LAST_POS: "kidzania_indoor_map_last_pos_v1",
  };

  const state = {
    floor: 1,
    scale: 1,
    panX: 0,
    panY: 0,
    minScale: 0.2,
    maxScale: 3.5,
    selectedId: null,
    hoveredId: null,
    starredIds: loadJsonSet(STORAGE_KEYS.STARS),
    drawerOpen: false,
    drawerTab: "starred", // 'starred' | 'directory'
    drawerFloorFilter: "all",
    drawerCategoryFilter: "all",
    pickingLocation: false,

    // Indoor positioning state
    location: null, // { floor, x, y, accuracyMeters, headingDeg, source: 'gps'|'manual'|'demo', updatedAt }
    gpsWatchId: null,
    gpsRaw: null, // latest { lat, lng, accuracy }
    gpsAnchors: loadJsonArray(STORAGE_KEYS.ANCHORS),
    compassHeadingDeg: null,
    compassListening: false,
    demoTimer: null,
    demoStepIdx: 0,
    demoProgress: 0,
  };

  // DOM refs
  const els = {
    viewport: document.getElementById("map-viewport"),
    stage: document.getElementById("map-stage"),
    mapImage: document.getElementById("map-image"),
    hitboxSvg: document.getElementById("hitbox-svg"),
    pinnedLayer: document.getElementById("pinned-layer"),
    locationLayer: document.getElementById("location-layer"),
    popupLayer: document.getElementById("popup-layer"),

    searchInput: document.getElementById("search-input"),
    searchClear: document.getElementById("search-clear"),
    searchResults: document.getElementById("search-results"),
    btnStarredDrawer: document.getElementById("btn-starred-drawer"),
    btnDirectoryDrawer: document.getElementById("btn-directory-drawer"),
    starredCount: document.getElementById("starred-count"),

    floorBtns: Array.from(document.querySelectorAll(".floor-btn")),
    floor1StarInd: document.getElementById("floor1-star-ind"),
    floor1StarNum: document.getElementById("floor1-star-num"),
    floor2StarInd: document.getElementById("floor2-star-ind"),
    floor2StarNum: document.getElementById("floor2-star-num"),
    floor1LocInd: document.getElementById("floor1-loc-ind"),
    floor2LocInd: document.getElementById("floor2-loc-ind"),

    drawer: document.getElementById("side-drawer"),
    tabStarred: document.getElementById("tab-starred"),
    tabDirectory: document.getElementById("tab-directory"),
    drawerClose: document.getElementById("drawer-close"),
    drawerFloorFilters: document.getElementById("drawer-floor-filters"),
    drawerStarredActions: document.getElementById("drawer-starred-actions"),
    btnClearAllStars: document.getElementById("btn-clear-all-stars"),
    drawerCategoryFilters: document.getElementById("drawer-category-filters"),
    drawerList: document.getElementById("drawer-list"),

    otherFloorBanner: document.getElementById("other-floor-banner"),
    otherFloorText: document.getElementById("other-floor-text"),
    btnJumpLocFloor: document.getElementById("btn-jump-loc-floor"),
    pickerBanner: document.getElementById("picker-banner"),
    pickerBannerText: document.getElementById("picker-banner-text"),
    btnCancelPicker: document.getElementById("btn-cancel-picker"),

    btnZoomIn: document.getElementById("btn-zoom-in"),
    btnZoomOut: document.getElementById("btn-zoom-out"),
    btnZoomFit: document.getElementById("btn-zoom-fit"),

    gpsPanel: document.getElementById("gps-panel"),
    btnGpsCollapse: document.getElementById("btn-gps-collapse"),
    btnGpsQuick: document.getElementById("btn-gps-quick"),
    btnGpsExpand: document.getElementById("btn-gps-expand"),
    gpsFabDot: document.getElementById("gps-fab-dot"),
    gpsFabLabel: document.getElementById("gps-fab-label"),
    gpsDetailStatus: document.getElementById("gps-detail-status"),
    gpsNearestCard: document.getElementById("gps-nearest-card"),
    gpsFloorReadout: document.getElementById("gps-floor-readout"),
    gpsNearestText: document.getElementById("gps-nearest-text"),
    gpsAccuracyText: document.getElementById("gps-accuracy-text"),
    btnToggleGps: document.getElementById("btn-toggle-gps"),
    lblToggleGps: document.getElementById("lbl-toggle-gps"),
    btnPickLocation: document.getElementById("btn-pick-location"),
    btnToggleDemo: document.getElementById("btn-toggle-demo"),
    lblToggleDemo: document.getElementById("lbl-toggle-demo"),
    btnCenterLocation: document.getElementById("btn-center-location"),
    btnClearLocation: document.getElementById("btn-clear-location"),
    gpsCalibrationInfo: document.getElementById("gps-calibration-info"),

    toast: document.getElementById("toast"),
  };

  const facilityMap = new Map(DATA.facilities.map((f) => [f.id, f]));

  /* ================= LocalStorage helpers ================= */
  function loadJsonSet(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return new Set();
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? new Set(arr) : new Set();
    } catch {
      return new Set();
    }
  }

  function saveStars() {
    try {
      localStorage.setItem(STORAGE_KEYS.STARS, JSON.stringify(Array.from(state.starredIds)));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }

  function loadJsonArray(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function saveAnchors() {
    try {
      localStorage.setItem(STORAGE_KEYS.ANCHORS, JSON.stringify(state.gpsAnchors));
    } catch {
      // ignore
    }
  }

  function saveLastLocation(loc) {
    try {
      if (loc) localStorage.setItem(STORAGE_KEYS.LAST_POS, JSON.stringify(loc));
      else localStorage.removeItem(STORAGE_KEYS.LAST_POS);
    } catch {
      // ignore
    }
  }

  function loadLastLocation() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.LAST_POS);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (obj && (obj.floor === 1 || obj.floor === 2) && Number.isFinite(obj.x) && Number.isFinite(obj.y)) {
        return obj;
      }
      return null;
    } catch {
      return null;
    }
  }

  /* ================= Toast ================= */
  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.add("hidden");
    }, 2400);
  }

  /* ================= Floor & Hitbox Setup ================= */
  function switchFloor(floorId, { fit = false, keepSelection = false } = {}) {
    floorId = Number(floorId) === 2 ? 2 : 1;
    state.floor = floorId;
    if (!keepSelection) {
      state.selectedId = null;
      state.hoveredId = null;
    }

    const fl = DATA.floors[String(floorId)];
    els.mapImage.src = fl.image;
    els.mapImage.alt = `${fl.name} 平面地圖`;
    els.mapImage.style.width = `${fl.width}px`;
    els.mapImage.style.height = `${fl.height}px`;
    els.stage.style.width = `${fl.width}px`;
    els.stage.style.height = `${fl.height}px`;

    els.hitboxSvg.setAttribute("viewBox", `0 0 ${fl.width} ${fl.height}`);
    els.hitboxSvg.setAttribute("width", fl.width);
    els.hitboxSvg.setAttribute("height", fl.height);
    buildHitboxSvg();

    els.floorBtns.forEach((btn) => {
      const active = Number(btn.dataset.floor) === floorId;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });

    if (fit) {
      fitToViewport();
    } else {
      clampPan();
      applyTransform();
    }

    renderAllOverlays();
    updateFloorIndicators();
    updateLocationUI();
  }

  function buildHitboxSvg() {
    const floorFacs = DATA.facilities.filter((f) => f.floor === state.floor);
    const frag = document.createDocumentFragment();
    floorFacs.forEach((fac) => {
      fac.boxes.forEach((box) => {
        const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
        rect.setAttribute("x", box[0]);
        rect.setAttribute("y", box[1]);
        rect.setAttribute("width", box[2] - box[0]);
        rect.setAttribute("height", box[3] - box[1]);
        rect.setAttribute("rx", 8);
        rect.dataset.facId = fac.id;
        rect.classList.add("hitbox-rect");
        frag.appendChild(rect);
      });
    });
    els.hitboxSvg.replaceChildren(frag);
    refreshHitboxClasses();
  }

  function refreshHitboxClasses() {
    const rects = els.hitboxSvg.querySelectorAll(".hitbox-rect");
    rects.forEach((r) => {
      const fid = r.dataset.facId;
      r.classList.toggle("hovered", fid === state.hoveredId && fid !== state.selectedId);
      r.classList.toggle("selected", fid === state.selectedId);
      r.classList.toggle("starred", state.starredIds.has(fid) && fid !== state.selectedId);
    });
  }

  /* ================= Coordinate & Viewport Math ================= */
  function fitToViewport() {
    const vw = els.viewport.clientWidth || window.innerWidth;
    const vh = els.viewport.clientHeight || window.innerHeight;
    const fl = DATA.floors[String(state.floor)];
    const padX = vw < 640 ? 20 : 80;
    const padY = vw < 640 ? 150 : 120;
    const fitScale = Math.min((vw - padX) / fl.width, (vh - padY) / fl.height);
    state.minScale = Math.max(0.14, fitScale * 0.65);
    state.scale = Math.max(state.minScale, Math.min(1.5, fitScale));
    state.panX = (vw - fl.width * state.scale) / 2;
    state.panY = (vh - fl.height * state.scale) / 2 + (vw < 640 ? 24 : 10);
    applyTransform();
  }

  function clampPan() {
    const vw = els.viewport.clientWidth || window.innerWidth;
    const vh = els.viewport.clientHeight || window.innerHeight;
    const fl = DATA.floors[String(state.floor)];
    const w = fl.width * state.scale;
    const h = fl.height * state.scale;
    const margin = 100;
    state.panX = Math.min(vw - margin, Math.max(margin - w, state.panX));
    state.panY = Math.min(vh - margin, Math.max(margin - h, state.panY));
  }

  function applyTransform() {
    els.stage.style.transform = `translate3d(${state.panX}px, ${state.panY}px, 0) scale(${state.scale})`;
    renderOverlayPositions();
  }

  function screenToMap(clientX, clientY) {
    const rect = els.viewport.getBoundingClientRect();
    return {
      x: (clientX - rect.left - state.panX) / state.scale,
      y: (clientY - rect.top - state.panY) / state.scale,
    };
  }

  function mapToScreen(mapX, mapY) {
    return {
      x: mapX * state.scale + state.panX,
      y: mapY * state.scale + state.panY,
    };
  }

  function zoomAt(factor, clientX, clientY) {
    const rect = els.viewport.getBoundingClientRect();
    const sx = clientX ?? rect.width / 2;
    const sy = clientY ?? rect.height / 2;
    const newScale = Math.max(state.minScale, Math.min(state.maxScale, state.scale * factor));
    const ratio = newScale / state.scale;
    state.panX = sx - (sx - state.panX) * ratio;
    state.panY = sy - (sy - state.panY) * ratio;
    state.scale = newScale;
    clampPan();
    applyTransform();
  }

  function focusOnPoint(floorId, mapX, mapY, targetScale = null) {
    const needSwitch = Number(floorId) !== state.floor;
    if (needSwitch) {
      switchFloor(floorId, { fit: false, keepSelection: true });
    }
    const vw = els.viewport.clientWidth || window.innerWidth;
    const vh = els.viewport.clientHeight || window.innerHeight;
    if (targetScale !== null) {
      state.scale = Math.max(state.minScale, Math.min(state.maxScale, targetScale));
    } else if (state.scale < 0.55) {
      state.scale = Math.min(1.0, Math.max(0.65, state.minScale * 2));
    }
    state.panX = vw / 2 - mapX * state.scale;
    state.panY = vh / 2 - mapY * state.scale;
    clampPan();
    applyTransform();
  }

  /* ================= Hit Testing ================= */
  function hitTestFacility(floorId, mapX, mapY) {
    const list = DATA.facilities.filter((f) => f.floor === floorId);

    // 1. Direct badge circle priority (radius 40px)
    let bestCircle = null;
    let bestDist = 42;
    for (const fac of list) {
      const d = Math.hypot(mapX - fac.x, mapY - fac.y);
      if (d <= bestDist) {
        bestDist = d;
        bestCircle = fac;
      }
    }
    if (bestCircle) return bestCircle;

    // 2. Bounding box hit, smallest box area wins (keeps nested icons clickable)
    let bestBoxFac = null;
    let bestArea = Infinity;
    let bestCenterDist = Infinity;
    for (const fac of list) {
      for (const b of fac.boxes) {
        if (mapX >= b[0] && mapX <= b[2] && mapY >= b[1] && mapY <= b[3]) {
          const area = (b[2] - b[0]) * (b[3] - b[1]);
          const dist = Math.hypot(mapX - fac.x, mapY - fac.y);
          if (area < bestArea - 1 || (Math.abs(area - bestArea) <= 1 && dist < bestCenterDist)) {
            bestArea = area;
            bestCenterDist = dist;
            bestBoxFac = fac;
          }
        }
      }
    }
    return bestBoxFac;
  }

  /* ================= Starring & Popups ================= */
  function toggleStar(facId) {
    const fac = facilityMap.get(facId);
    if (!fac) return;
    if (state.starredIds.has(facId)) {
      state.starredIds.delete(facId);
      showToast(`已取消固定「${fac.name}」`);
    } else {
      state.starredIds.add(facId);
      showToast(`已固定顯示「${fac.name}」（儲存於瀏覽器）`);
    }
    saveStars();
    renderAllOverlays();
    updateFloorIndicators();
    renderDrawerList();
  }

  function clearAllStars() {
    if (state.starredIds.size === 0) return;
    state.starredIds.clear();
    saveStars();
    renderAllOverlays();
    updateFloorIndicators();
    renderDrawerList();
    showToast("已清除所有星號標記");
  }

  function selectFacility(facId, { pan = false } = {}) {
    const fac = facilityMap.get(facId);
    if (!fac) return;
    if (fac.floor !== state.floor) {
      switchFloor(fac.floor, { fit: false, keepSelection: true });
    }
    state.selectedId = fac.id;
    if (pan) {
      focusOnPoint(fac.floor, fac.x, fac.y);
    }
    renderAllOverlays();
  }

  function renderAllOverlays() {
    refreshHitboxClasses();
    renderPinnedChips();
    renderPopup();
    renderLocationMarker();
    renderOverlayPositions();
  }

  function renderPinnedChips() {
    const frag = document.createDocumentFragment();
    for (const facId of state.starredIds) {
      const fac = facilityMap.get(facId);
      if (!fac || fac.floor !== state.floor) continue;
      // Hide pinned chip while its full popup is open right on top of it
      if (fac.id === state.selectedId) continue;

      const chip = document.createElement("div");
      chip.className = "pinned-chip";
      chip.dataset.facId = fac.id;
      chip.dataset.mapX = fac.x;
      chip.dataset.mapY = fac.y;

      const starBtn = document.createElement("button");
      starBtn.type = "button";
      starBtn.className = "pinned-star-btn";
      starBtn.title = "點星號取消固定";
      starBtn.setAttribute("aria-label", `取消固定 ${fac.name}`);
      starBtn.textContent = "★";
      starBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleStar(fac.id);
      });

      chip.appendChild(starBtn);
      if (fac.code && fac.code.length <= 3) {
        const codeSpan = document.createElement("span");
        codeSpan.className = "pinned-chip-code";
        codeSpan.textContent = fac.code;
        chip.appendChild(codeSpan);
      }
      const nameSpan = document.createElement("span");
      nameSpan.textContent = fac.name;
      chip.appendChild(nameSpan);

      chip.addEventListener("click", (e) => {
        e.stopPropagation();
        selectFacility(fac.id, { pan: false });
      });

      frag.appendChild(chip);
    }
    els.pinnedLayer.replaceChildren(frag);
  }

  function renderPopup() {
    if (!state.selectedId) {
      els.popupLayer.replaceChildren();
      return;
    }
    const fac = facilityMap.get(state.selectedId);
    if (!fac || fac.floor !== state.floor) {
      els.popupLayer.replaceChildren();
      return;
    }

    const isStarred = state.starredIds.has(fac.id);
    const popup = document.createElement("div");
    popup.className = "facility-popup";
    popup.dataset.mapX = fac.x;
    popup.dataset.mapY = fac.y;

    const header = document.createElement("div");
    header.className = "popup-header";

    const titleWrap = document.createElement("div");
    titleWrap.className = "popup-title-wrap";

    const codeBadge = document.createElement("span");
    codeBadge.className = `popup-code type-${fac.type}`;
    codeBadge.textContent = fac.code || "點";
    titleWrap.appendChild(codeBadge);

    const h3 = document.createElement("h3");
    h3.className = "popup-name";
    h3.textContent = fac.name;
    titleWrap.appendChild(h3);

    const starBtn = document.createElement("button");
    starBtn.type = "button";
    starBtn.className = `popup-star-btn${isStarred ? " starred" : ""}`;
    starBtn.title = isStarred ? "點星號取消固定顯示" : "固定顯示名稱於此位置";
    starBtn.setAttribute("aria-pressed", isStarred ? "true" : "false");
    starBtn.innerHTML = `<span>${isStarred ? "★" : "☆"}</span><span class="popup-star-label">${isStarred ? "已固定" : "固定"}</span>`;
    starBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleStar(fac.id);
    });

    header.appendChild(titleWrap);
    header.appendChild(starBtn);
    popup.appendChild(header);

    const meta = document.createElement("div");
    meta.className = "popup-meta";
    const floorLabel = DATA.floors[String(fac.floor)].label;
    if (fac.sponsor) {
      const sp = document.createElement("span");
      sp.className = "popup-sponsor";
      sp.textContent = fac.sponsor;
      meta.appendChild(sp);
      meta.appendChild(document.createTextNode(` ・ ${fac.category}（${floorLabel}）`));
    } else {
      meta.textContent = `${fac.category}（${floorLabel}）`;
    }
    popup.appendChild(meta);

    const footer = document.createElement("div");
    footer.className = "popup-footer";

    const checkinBtn = document.createElement("button");
    checkinBtn.type = "button";
    checkinBtn.className = "popup-checkin-btn";
    checkinBtn.textContent = "📍 設為目前位置";
    checkinBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setManualOrCalibratedPosition(fac.floor, fac.x, fac.y, fac.name);
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "popup-close-btn";
    closeBtn.textContent = "關閉";
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.selectedId = null;
      renderAllOverlays();
    });

    footer.appendChild(checkinBtn);
    footer.appendChild(closeBtn);
    popup.appendChild(footer);

    els.popupLayer.replaceChildren(popup);
  }

  function renderLocationMarker() {
    const loc = state.location;
    if (!loc || loc.floor !== state.floor) {
      els.locationLayer.replaceChildren();
      return;
    }

    const fl = DATA.floors[String(state.floor)];
    const marker = document.createElement("div");
    marker.className = "user-location-marker";
    marker.dataset.mapX = loc.x;
    marker.dataset.mapY = loc.y;
    marker.dataset.accuracyM = loc.accuracyMeters || 6;

    const ring = document.createElement("div");
    ring.className = "loc-accuracy-ring";
    const pxDiameter = Math.max(28, Math.min(240, ((loc.accuracyMeters || 6) / fl.metersPerPx) * 2 * state.scale));
    ring.style.width = `${pxDiameter}px`;
    ring.style.height = `${pxDiameter}px`;
    marker.appendChild(ring);

    if (Number.isFinite(loc.headingDeg)) {
      const cone = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      cone.setAttribute("viewBox", "0 0 64 64");
      cone.classList.add("loc-heading-cone");
      // Map north is 45 deg clockwise from up; rotate heading relative to map up
      const mapHeading = loc.headingDeg - (fl.northAngleDeg || 0);
      cone.style.transform = `rotate(${mapHeading}deg)`;
      cone.innerHTML = `<defs><linearGradient id="coneGrad" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#2563eb" stop-opacity="0.45"/><stop offset="100%" stop-color="#2563eb" stop-opacity="0"/></linearGradient></defs><path d="M32 32 L14 6 A28 28 0 0 1 50 6 Z" fill="url(#coneGrad)" />`;
      marker.appendChild(cone);
    }

    const pulse = document.createElement("div");
    pulse.className = "loc-pulse";
    marker.appendChild(pulse);

    const dot = document.createElement("div");
    dot.className = "loc-dot";
    marker.appendChild(dot);

    const tag = document.createElement("div");
    tag.className = "loc-label-tag";
    tag.textContent = "目前位置";
    marker.appendChild(tag);

    els.locationLayer.replaceChildren(marker);
  }

  function renderOverlayPositions() {
    const vh = els.viewport.clientHeight || window.innerHeight;
    const vw = els.viewport.clientWidth || window.innerWidth;

    els.pinnedLayer.querySelectorAll(".pinned-chip").forEach((el) => {
      const pt = mapToScreen(Number(el.dataset.mapX), Number(el.dataset.mapY));
      el.style.left = `${pt.x}px`;
      el.style.top = `${pt.y}px`;
    });

    const popup = els.popupLayer.querySelector(".facility-popup");
    if (popup) {
      const pt = mapToScreen(Number(popup.dataset.mapX), Number(popup.dataset.mapY));
      const clampedX = Math.max(145, Math.min(vw - 145, pt.x));
      popup.style.left = `${clampedX}px`;
      popup.style.top = `${pt.y}px`;
      const nearTopHud = pt.y < 230 || (pt.y < 290 && clampedX < 460) || (pt.y < 245 && clampedX > vw - 260);
      popup.classList.toggle("flip-below", nearTopHud && vh > 380);
    }

    const locEl = els.locationLayer.querySelector(".user-location-marker");
    if (locEl) {
      const pt = mapToScreen(Number(locEl.dataset.mapX), Number(locEl.dataset.mapY));
      locEl.style.left = `${pt.x}px`;
      locEl.style.top = `${pt.y}px`;
      const ring = locEl.querySelector(".loc-accuracy-ring");
      if (ring) {
        const fl = DATA.floors[String(state.floor)];
        const accM = Number(locEl.dataset.accuracyM) || 6;
        const pxD = Math.max(28, Math.min(240, (accM / fl.metersPerPx) * 2 * state.scale));
        ring.style.width = `${pxD}px`;
        ring.style.height = `${pxD}px`;
      }
    }
  }

  /* ================= Floor & Star Indicators ================= */
  function updateFloorIndicators() {
    let f1Count = 0;
    let f2Count = 0;
    for (const id of state.starredIds) {
      const fac = facilityMap.get(id);
      if (!fac) continue;
      if (fac.floor === 1) f1Count++;
      else if (fac.floor === 2) f2Count++;
    }
    els.starredCount.textContent = String(f1Count + f2Count);

    els.floor1StarNum.textContent = String(f1Count);
    els.floor1StarInd.classList.toggle("hidden", f1Count === 0);

    els.floor2StarNum.textContent = String(f2Count);
    els.floor2StarInd.classList.toggle("hidden", f2Count === 0);

    els.btnClearAllStars.classList.toggle("hidden", f1Count + f2Count === 0);
  }

  /* ================= Search & Side Drawer ================= */
  function handleSearch() {
    const q = els.searchInput.value.trim().toLowerCase();
    els.searchClear.classList.toggle("hidden", !q);
    if (!q) {
      els.searchResults.classList.add("hidden");
      els.searchResults.replaceChildren();
      return;
    }

    const matches = DATA.facilities.filter((f) => {
      return (
        f.name.toLowerCase().includes(q) ||
        (f.code && f.code.toLowerCase() === q) ||
        (f.code && f.code.toLowerCase().includes(q)) ||
        (f.sponsor && f.sponsor.toLowerCase().includes(q)) ||
        f.category.toLowerCase().includes(q)
      );
    }).slice(0, 14);

    if (matches.length === 0) {
      els.searchResults.innerHTML = `<div class="drawer-empty" style="padding:14px">找不到符合「${escapeHtml(q)}」的設施</div>`;
      els.searchResults.classList.remove("hidden");
      return;
    }

    const frag = document.createDocumentFragment();
    matches.forEach((fac) => {
      const row = document.createElement("div");
      row.className = "search-item";
      row.setAttribute("role", "option");

      const main = document.createElement("div");
      main.className = "search-item-main";
      main.innerHTML = `<span class="search-item-floor">${fac.floor}F</span><span class="popup-code type-${fac.type}" style="min-width:20px;height:20px;font-size:11px">${escapeHtml(fac.code)}</span><span style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(fac.name)}</span>`;
      row.appendChild(main);

      const star = document.createElement("button");
      star.type = "button";
      star.className = `row-star-btn${state.starredIds.has(fac.id) ? " starred" : ""}`;
      star.textContent = state.starredIds.has(fac.id) ? "★" : "☆";
      star.title = state.starredIds.has(fac.id) ? "取消固定" : "固定星號";
      star.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleStar(fac.id);
        handleSearch();
      });
      row.appendChild(star);

      row.addEventListener("click", () => {
        els.searchResults.classList.add("hidden");
        selectFacility(fac.id, { pan: true });
      });

      frag.appendChild(row);
    });

    els.searchResults.replaceChildren(frag);
    els.searchResults.classList.remove("hidden");
  }

  function openDrawer(tab) {
    state.drawerOpen = true;
    state.drawerTab = tab;
    els.drawer.classList.remove("hidden");
    els.tabStarred.classList.toggle("active", tab === "starred");
    els.tabDirectory.classList.toggle("active", tab === "directory");
    els.btnStarredDrawer.classList.toggle("active", tab === "starred");
    els.btnDirectoryDrawer.classList.toggle("active", tab === "directory");
    els.drawerStarredActions.classList.toggle("hidden", tab !== "starred");
    els.drawerCategoryFilters.classList.toggle("hidden", tab !== "directory");
    if (tab === "directory" && els.drawerCategoryFilters.childElementCount === 0) {
      buildCategoryFilters();
    }
    renderDrawerList();
  }

  function closeDrawer() {
    state.drawerOpen = false;
    els.drawer.classList.add("hidden");
    els.btnStarredDrawer.classList.remove("active");
    els.btnDirectoryDrawer.classList.remove("active");
  }

  function buildCategoryFilters() {
    const cats = ["all", "職業體驗", "城市服務", "餐飲美食", "購物娛樂", "幼兒區", "城市景點", "服務設施"];
    const frag = document.createDocumentFragment();
    cats.forEach((cat) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `chip-btn${state.drawerCategoryFilter === cat ? " active" : ""}`;
      btn.textContent = cat === "all" ? "全部分類" : cat;
      btn.addEventListener("click", () => {
        state.drawerCategoryFilter = cat;
        els.drawerCategoryFilters.querySelectorAll(".chip-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        renderDrawerList();
      });
      frag.appendChild(btn);
    });
    els.drawerCategoryFilters.replaceChildren(frag);
  }

  function renderDrawerList() {
    if (!state.drawerOpen) return;

    let items = DATA.facilities;
    if (state.drawerTab === "starred") {
      items = items.filter((f) => state.starredIds.has(f.id));
    } else if (state.drawerCategoryFilter !== "all") {
      items = items.filter((f) => f.category.startsWith(state.drawerCategoryFilter));
    }

    if (state.drawerFloorFilter !== "all") {
      const fl = Number(state.drawerFloorFilter);
      items = items.filter((f) => f.floor === fl);
    }

    if (items.length === 0) {
      els.drawerList.innerHTML =
        state.drawerTab === "starred"
          ? `<div class="drawer-empty">尚未標記任何星號設施。<br/>點擊地圖上的任意位置並按下「☆」星號，即可將名稱固定顯示在地圖上並自動儲存在瀏覽器中。</div>`
          : `<div class="drawer-empty">此分類與樓層下無符合的設施。</div>`;
      return;
    }

    const frag = document.createDocumentFragment();
    items.forEach((fac) => {
      const row = document.createElement("div");
      row.className = "facility-row";

      const info = document.createElement("div");
      info.className = "facility-row-info";

      const fTag = document.createElement("span");
      fTag.className = "search-item-floor";
      fTag.textContent = `${fac.floor}F`;
      info.appendChild(fTag);

      const code = document.createElement("span");
      code.className = `popup-code type-${fac.type}`;
      code.style.cssText = "min-width:22px;height:22px;font-size:11px";
      code.textContent = fac.code;
      info.appendChild(code);

      const textBox = document.createElement("div");
      textBox.className = "facility-row-text";
      const title = document.createElement("div");
      title.className = "facility-row-title";
      title.textContent = fac.name;
      const sub = document.createElement("div");
      sub.className = "facility-row-sub";
      sub.textContent = fac.sponsor ? `${fac.sponsor} ・ ${fac.category}` : fac.category;
      textBox.appendChild(title);
      textBox.appendChild(sub);
      info.appendChild(textBox);

      const starBtn = document.createElement("button");
      starBtn.type = "button";
      const starred = state.starredIds.has(fac.id);
      starBtn.className = `row-star-btn${starred ? " starred" : ""}`;
      starBtn.textContent = starred ? "★" : "☆";
      starBtn.title = starred ? "取消星號固定" : "固定星號於地圖";
      starBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleStar(fac.id);
      });

      row.appendChild(info);
      row.appendChild(starBtn);
      row.addEventListener("click", () => {
        selectFacility(fac.id, { pan: true });
      });

      frag.appendChild(row);
    });
    els.drawerList.replaceChildren(frag);
  }

  /* ================= Indoor Positioning Engine ================= */
  function findNearestFacility(floorId, mapX, mapY) {
    const fl = DATA.floors[String(floorId)];
    let nearest = null;
    let minPx = Infinity;
    for (const fac of DATA.facilities) {
      if (fac.floor !== floorId) continue;
      const d = Math.hypot(mapX - fac.x, mapY - fac.y);
      if (d < minPx) {
        minPx = d;
        nearest = fac;
      }
    }
    if (!nearest) return null;
    return {
      facility: nearest,
      meters: Math.max(1, Math.round(minPx * fl.metersPerPx)),
    };
  }

  function updateLocationUI() {
    const loc = state.location;
    const hasLoc = Boolean(loc);

    els.floor1LocInd.classList.toggle("hidden", !hasLoc || loc.floor !== 1);
    els.floor2LocInd.classList.toggle("hidden", !hasLoc || loc.floor !== 2);

    els.btnGpsQuick.classList.toggle("active", hasLoc || state.gpsWatchId !== null || state.demoTimer !== null);
    els.btnCenterLocation.disabled = !hasLoc;

    if (hasLoc) {
      const flLabel = DATA.floors[String(loc.floor)].label;
      const near = findNearestFacility(loc.floor, loc.x, loc.y);
      els.gpsFabLabel.textContent = near ? `${flLabel} ・ ${near.facility.name}` : `目前位置 (${flLabel})`;
      els.gpsNearestCard.classList.remove("hidden");
      els.gpsFloorReadout.textContent = flLabel;
      els.gpsNearestText.textContent = near ? `鄰近：${near.facility.name}（約 ${near.meters} m）` : "地圖上已顯示位置";
      const srcLabel =
        loc.source === "gps" ? "GPS + 羅盤推算" : loc.source === "demo" ? "模擬室內導覽" : "室內點位打卡";
      els.gpsAccuracyText.textContent = `來源：${srcLabel} ｜ 誤差半徑約 ${Math.round(loc.accuracyMeters || 5)} m`;
    } else {
      els.gpsFabLabel.textContent = state.gpsWatchId !== null ? "定位搜尋中…" : "室內定位";
      els.gpsNearestCard.classList.add("hidden");
    }

    // Banner if user is currently viewing the other floor
    if (hasLoc && loc.floor !== state.floor) {
      const targetName = DATA.floors[String(loc.floor)].name;
      els.otherFloorText.textContent = `目前位置在 ${targetName}`;
      els.otherFloorBanner.classList.remove("hidden");
    } else {
      els.otherFloorBanner.classList.add("hidden");
    }

    // Calibration summary
    if (state.gpsAnchors.length === 0) {
      els.gpsCalibrationInfo.textContent =
        "提示：室內無 GPS 訊號時，可點擊地圖設定目前位置；若已啟動 GPS，點擊地圖即可綁定校正點（支援 1 點羅盤推算與 2 點雙錨點精準對齊）。";
    } else if (state.gpsAnchors.length === 1) {
      els.gpsCalibrationInfo.textContent =
        "已綁定 1 個 GPS 校正點（使用單點+指北方向推算）。再校正 1 個不同位置的點位可進一步提升精準度。";
    } else {
      els.gpsCalibrationInfo.textContent = `已綁定 ${state.gpsAnchors.length} 個 GPS 校正點（自動進行空間仿射轉換）。`;
    }
  }

  function setPosition(floorId, mapX, mapY, { accuracyMeters = 4, headingDeg = null, source = "manual", autoPan = false, autoSwitchFloor = false } = {}) {
    const fl = DATA.floors[String(floorId)];
    const clampedX = Math.max(20, Math.min(fl.width - 20, mapX));
    const clampedY = Math.max(20, Math.min(fl.height - 20, mapY));

    state.location = {
      floor: floorId,
      x: clampedX,
      y: clampedY,
      accuracyMeters,
      headingDeg: headingDeg !== null ? headingDeg : state.compassHeadingDeg,
      source,
      updatedAt: Date.now(),
    };

    if (source === "manual") {
      saveLastLocation(state.location);
    }

    if (autoSwitchFloor && floorId !== state.floor) {
      switchFloor(floorId, { fit: false, keepSelection: true });
    }
    if (autoPan) {
      focusOnPoint(floorId, clampedX, clampedY);
    } else {
      renderLocationMarker();
      renderOverlayPositions();
    }
    updateLocationUI();
  }

  function setManualOrCalibratedPosition(floorId, mapX, mapY, label = "") {
    stopDemo();
    // If GPS has a live fix, bind a calibration anchor automatically
    if (state.gpsRaw) {
      state.gpsAnchors.push({
        lat: state.gpsRaw.lat,
        lng: state.gpsRaw.lng,
        floor: floorId,
        x: mapX,
        y: mapY,
      });
      if (state.gpsAnchors.length > 4) state.gpsAnchors.shift();
      saveAnchors();
      showToast(label ? `已校正並定位於「${label}」` : "已更新目前位置並綁定 GPS 校正點");
    } else {
      showToast(label ? `已設定目前位置：「${label}」` : "已設定目前位置");
    }

    setPosition(floorId, mapX, mapY, {
      accuracyMeters: state.gpsRaw ? Math.min(18, state.gpsRaw.accuracy || 6) : 4,
      source: "manual",
    });
  }

  /* ---- Lat/Lng to Map Projection ---- */
  function latLngDeltaMeters(lat1, lng1, lat2, lng2) {
    const rad = Math.PI / 180;
    const meanLat = ((lat1 + lat2) / 2) * rad;
    const dNorth = (lat2 - lat1) * 111320;
    const dEast = (lng2 - lng1) * 111320 * Math.cos(meanLat);
    return { dEast, dNorth };
  }

  function convertMap1To2(x1, y1) {
    const t = DATA.floorTransform1to2;
    return { x: x1 * t.scale + t.offsetX, y: y1 * t.scale + t.offsetY };
  }

  function convertMap2To1(x2, y2) {
    const t = DATA.floorTransform1to2;
    return { x: (x2 - t.offsetX) / t.scale, y: (y2 - t.offsetY) / t.scale };
  }

  function projectGpsToFloorMap(lat, lng, targetFloor) {
    if (state.gpsAnchors.length === 0) return null;

    // Normalize all anchors into targetFloor coordinates
    const normAnchors = state.gpsAnchors.map((a) => {
      if (a.floor === targetFloor) return a;
      const converted = targetFloor === 2 ? convertMap1To2(a.x, a.y) : convertMap2To1(a.x, a.y);
      return { ...a, x: converted.x, y: converted.y };
    });

    const ref = normAnchors[0];
    const fl = DATA.floors[String(targetFloor)];

    if (normAnchors.length === 1) {
      // Single-anchor projection using map's 45-degree north angle and scale
      const { dEast, dNorth } = latLngDeltaMeters(ref.lat, ref.lng, lat, lng);
      const distM = Math.hypot(dEast, dNorth);
      // If GPS is very far (> 500m), anchor was probably from a different location or test mock
      if (distM > 500) return null;

      // North vector on map points at northAngleDeg clockwise from screen-up (0, -1)
      const rad = ((fl.northAngleDeg || 0) * Math.PI) / 180;
      const nx = Math.sin(rad);
      const ny = -Math.cos(rad);
      const ex = Math.cos(rad);
      const ey = Math.sin(rad);
      const dxPx = (dEast * ex + dNorth * nx) / fl.metersPerPx;
      const dyPx = (dEast * ey + dNorth * ny) / fl.metersPerPx;
      return { x: ref.x + dxPx, y: ref.y + dyPx };
    }

    // Two or more anchors: similarity transform from local East/North meters to map pixels
    const a1 = normAnchors[0];
    const a2 = normAnchors[normAnchors.length - 1];
    const m2 = latLngDeltaMeters(a1.lat, a1.lng, a2.lat, a2.lng);
    const lenM2 = m2.dEast * m2.dEast + m2.dNorth * m2.dNorth;
    if (lenM2 < 1) {
      return projectGpsSingleFallback(a1, lat, lng, fl);
    }
    const vx = a2.x - a1.x;
    const vy = a2.y - a1.y;
    // Solve [vx, vy] = [a*dE - b*dN, b*dE + a*dN]
    const a = (vx * m2.dEast + vy * m2.dNorth) / lenM2;
    const b = (vy * m2.dEast - vx * m2.dNorth) / lenM2;
    const q = latLngDeltaMeters(a1.lat, a1.lng, lat, lng);
    if (Math.hypot(q.dEast, q.dNorth) > 500) return null;
    return {
      x: a1.x + a * q.dEast - b * q.dNorth,
      y: a1.y + b * q.dEast + a * q.dNorth,
    };
  }

  function projectGpsSingleFallback(ref, lat, lng, fl) {
    const { dEast, dNorth } = latLngDeltaMeters(ref.lat, ref.lng, lat, lng);
    if (Math.hypot(dEast, dNorth) > 500) return null;
    const rad = ((fl.northAngleDeg || 0) * Math.PI) / 180;
    const nx = Math.sin(rad);
    const ny = -Math.cos(rad);
    const ex = Math.cos(rad);
    const ey = Math.sin(rad);
    return {
      x: ref.x + (dEast * ex + dNorth * nx) / fl.metersPerPx,
      y: ref.y + (dEast * ey + dNorth * ny) / fl.metersPerPx,
    };
  }

  function startCompassIfSupported() {
    if (state.compassListening) return;
    const handler = (ev) => {
      let heading = null;
      if (typeof ev.webkitCompassHeading === "number") {
        heading = ev.webkitCompassHeading;
      } else if (ev.alpha !== null && typeof ev.alpha === "number") {
        heading = (360 - ev.alpha) % 360;
      }
      if (heading !== null && Number.isFinite(heading)) {
        state.compassHeadingDeg = heading;
        if (state.location && state.location.source !== "demo") {
          state.location.headingDeg = heading;
          renderLocationMarker();
          renderOverlayPositions();
        }
      }
    };

    if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
      DeviceOrientationEvent.requestPermission()
        .then((res) => {
          if (res === "granted") {
            window.addEventListener("deviceorientation", handler, true);
            state.compassListening = true;
          }
        })
        .catch(() => {});
    } else if ("ondeviceorientationabsolute" in window) {
      window.addEventListener("deviceorientationabsolute", handler, true);
      state.compassListening = true;
    } else if ("ondeviceorientation" in window) {
      window.addEventListener("deviceorientation", handler, true);
      state.compassListening = true;
    }
  }

  function startGpsWatch() {
    stopDemo();
    if (!("geolocation" in navigator)) {
      els.gpsDetailStatus.textContent = "此瀏覽器不支援 Geolocation API，請改用點擊地圖定位";
      showToast("此瀏覽器不支援 GPS，可點擊地圖設定目前位置");
      return;
    }

    startCompassIfSupported();
    els.btnToggleGps.classList.add("running");
    els.lblToggleGps.textContent = "停止 GPS 定位";
    els.gpsDetailStatus.textContent = "正在取得瀏覽器定位訊號…";
    updateLocationUI();

    state.gpsWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude: lat, longitude: lng, accuracy, heading } = pos.coords;
        state.gpsRaw = { lat, lng, accuracy };
        if (Number.isFinite(heading)) {
          state.compassHeadingDeg = heading;
        }

        const projected = projectGpsToFloorMap(lat, lng, state.floor);
        if (projected) {
          els.gpsDetailStatus.textContent = `GPS 定位中（精確度 ±${Math.round(accuracy)} m）`;
          setPosition(state.floor, projected.x, projected.y, {
            accuracyMeters: Math.max(3, Math.min(35, accuracy || 8)),
            headingDeg: state.compassHeadingDeg,
            source: "gps",
          });
        } else if (state.gpsAnchors.length === 0) {
          els.gpsDetailStatus.textContent = `已收到 GPS 訊號（±${Math.round(accuracy)}m），請點「點擊地圖校正」綁定位置`;
          // If no calibration anchor yet, place at entrance as initial reference or prompt user
          if (!state.location) {
            openGpsPanel();
            showToast("已取得 GPS！請點擊地圖上的目前位置完成校正");
          }
        } else {
          els.gpsDetailStatus.textContent = `目前 GPS 位置距離已校正場館較遠，請重新點擊地圖校正`;
        }
      },
      (err) => {
        const msgMap = {
          1: "定位權限遭拒（請允許位置存取，或直接點擊地圖定位）",
          2: "無法偵測 GPS 位置（室內無訊號時請點擊地圖手動定位）",
          3: "取得 GPS 逾時（可重試或使用點擊地圖 / 模擬步行）",
        };
        els.gpsDetailStatus.textContent = msgMap[err.code] || "無法取得 GPS 定位";
        stopGpsWatch();
        openGpsPanel();
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }

  function stopGpsWatch() {
    if (state.gpsWatchId !== null && "geolocation" in navigator) {
      navigator.geolocation.clearWatch(state.gpsWatchId);
    }
    state.gpsWatchId = null;
    els.btnToggleGps.classList.remove("running");
    els.lblToggleGps.textContent = "啟動 GPS + 羅盤定位";
    updateLocationUI();
  }

  function startDemoWalk() {
    stopGpsWatch();
    if (state.demoTimer !== null) return;

    state.demoStepIdx = 0;
    state.demoProgress = 0;
    els.btnToggleDemo.classList.add("running");
    els.lblToggleDemo.textContent = "停止模擬步行";
    els.gpsDetailStatus.textContent = "模擬室內定位移動中（涵蓋 1F 與 2F）";

    const route = DATA.demoRoute;
    const first = route[0];
    setPosition(first.floor, first.x, first.y, {
      accuracyMeters: 4,
      headingDeg: 270,
      source: "demo",
      autoPan: true,
      autoSwitchFloor: true,
    });

    state.demoTimer = setInterval(() => {
      const curr = route[state.demoStepIdx];
      const nextIdx = (state.demoStepIdx + 1) % route.length;
      const next = route[nextIdx];

      if (curr.floor !== next.floor) {
        // Cross-floor transition via stairs/elevator
        state.demoStepIdx = nextIdx;
        state.demoProgress = 0;
        showToast(`模擬移動：${next.label}`);
        setPosition(next.floor, next.x, next.y, {
          accuracyMeters: 4,
          headingDeg: 45,
          source: "demo",
          autoPan: true,
          autoSwitchFloor: true,
        });
        return;
      }

      state.demoProgress += 0.08;
      if (state.demoProgress >= 1) {
        state.demoStepIdx = nextIdx;
        state.demoProgress = 0;
      }

      const t = Math.min(1, state.demoProgress);
      const x = curr.x + (next.x - curr.x) * t;
      const y = curr.y + (next.y - curr.y) * t;
      const fl = DATA.floors[String(curr.floor)];
      const angleScreenDeg = (Math.atan2(next.y - curr.y, next.x - curr.x) * 180) / Math.PI + 90;
      const compassHeading = (angleScreenDeg + (fl.northAngleDeg || 0) + 360) % 360;

      setPosition(curr.floor, x, y, {
        accuracyMeters: 4,
        headingDeg: compassHeading,
        source: "demo",
        autoPan: false,
        autoSwitchFloor: curr.floor !== state.floor,
      });
    }, 220);

    updateLocationUI();
  }

  function stopDemo() {
    if (state.demoTimer !== null) {
      clearInterval(state.demoTimer);
      state.demoTimer = null;
    }
    els.btnToggleDemo.classList.remove("running");
    els.lblToggleDemo.textContent = "模擬室內步行導覽";
  }

  function enterPickerMode() {
    state.pickingLocation = true;
    els.viewport.classList.add("picking-location");
    els.pickerBannerText.textContent = state.gpsRaw
      ? "請點擊地圖上您目前所在的位置（將同時綁定 GPS 校正點）"
      : "請點擊地圖上您目前所在的位置";
    els.pickerBanner.classList.remove("hidden");
  }

  function exitPickerMode() {
    state.pickingLocation = false;
    els.viewport.classList.remove("picking-location");
    els.pickerBanner.classList.add("hidden");
  }

  function openGpsPanel() {
    els.gpsPanel.classList.remove("hidden");
  }

  function closeGpsPanel() {
    els.gpsPanel.classList.add("hidden");
  }

  /* ================= Pointer Pan, Pinch & Tap ================= */
  const pointers = new Map();
  let dragStart = null;
  let movedDist = 0;
  let pinchStartDist = 0;
  let pinchStartScale = 1;

  els.viewport.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if (e.target.closest("#overlay-stage")) return;
    els.viewport.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 1) {
      dragStart = { x: e.clientX, y: e.clientY, panX: state.panX, panY: state.panY };
      movedDist = 0;
      els.viewport.classList.add("dragging");
    } else if (pointers.size === 2) {
      const pts = Array.from(pointers.values());
      pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartScale = state.scale;
    }
  });

  els.viewport.addEventListener("pointermove", (e) => {
    if (pointers.has(e.pointerId)) {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointers.size === 1 && dragStart) {
        const dx = e.clientX - dragStart.x;
        const dy = e.clientY - dragStart.y;
        movedDist = Math.max(movedDist, Math.hypot(dx, dy));
        if (movedDist > 4) {
          state.panX = dragStart.panX + dx;
          state.panY = dragStart.panY + dy;
          clampPan();
          applyTransform();
        }
      } else if (pointers.size === 2 && pinchStartDist > 0) {
        const pts = Array.from(pointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const cx = (pts[0].x + pts[1].x) / 2;
        const cy = (pts[0].y + pts[1].y) / 2;
        const targetScale = Math.max(state.minScale, Math.min(state.maxScale, pinchStartScale * (dist / pinchStartDist)));
        const factor = targetScale / state.scale;
        zoomAt(factor, cx, cy);
      }
      return;
    }

    // Hover feedback for desktop mouse
    if (e.pointerType === "mouse" && !state.pickingLocation) {
      const mp = screenToMap(e.clientX, e.clientY);
      const hit = hitTestFacility(state.floor, mp.x, mp.y);
      const newHover = hit ? hit.id : null;
      if (newHover !== state.hoveredId) {
        state.hoveredId = newHover;
        refreshHitboxClasses();
        els.viewport.style.cursor = newHover ? "pointer" : "grab";
      }
    }
  });

  function handlePointerUpOrCancel(e) {
    const wasTap = pointers.size === 1 && movedDist <= 6 && e.type === "pointerup";
    pointers.delete(e.pointerId);
    if (pointers.size === 0) {
      dragStart = null;
      els.viewport.classList.remove("dragging");
    }

    if (!wasTap) return;

    const mp = screenToMap(e.clientX, e.clientY);
    if (state.pickingLocation) {
      const fl = DATA.floors[String(state.floor)];
      if (mp.x >= 0 && mp.x <= fl.width && mp.y >= 0 && mp.y <= fl.height) {
        const hit = hitTestFacility(state.floor, mp.x, mp.y);
        exitPickerMode();
        setManualOrCalibratedPosition(state.floor, mp.x, mp.y, hit ? hit.name : "");
      }
      return;
    }

    const hit = hitTestFacility(state.floor, mp.x, mp.y);
    if (hit) {
      selectFacility(hit.id, { pan: false });
    } else if (state.selectedId) {
      state.selectedId = null;
      renderAllOverlays();
    }
  }

  els.viewport.addEventListener("pointerup", handlePointerUpOrCancel);
  els.viewport.addEventListener("pointercancel", handlePointerUpOrCancel);

  els.viewport.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
      zoomAt(factor, e.clientX, e.clientY);
    },
    { passive: false }
  );

  /* ================= UI Event Bindings ================= */
  els.floorBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      switchFloor(Number(btn.dataset.floor), { fit: true, keepSelection: false });
    });
  });

  els.btnZoomIn.addEventListener("click", () => zoomAt(1.25));
  els.btnZoomOut.addEventListener("click", () => zoomAt(1 / 1.25));
  els.btnZoomFit.addEventListener("click", fitToViewport);

  els.searchInput.addEventListener("input", handleSearch);
  els.searchInput.addEventListener("focus", handleSearch);
  els.searchClear.addEventListener("click", () => {
    els.searchInput.value = "";
    handleSearch();
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest("#hud-top-left")) {
      els.searchResults.classList.add("hidden");
    }
  });

  els.btnStarredDrawer.addEventListener("click", () => {
    if (state.drawerOpen && state.drawerTab === "starred") closeDrawer();
    else openDrawer("starred");
  });

  els.btnDirectoryDrawer.addEventListener("click", () => {
    if (state.drawerOpen && state.drawerTab === "directory") closeDrawer();
    else openDrawer("directory");
  });

  els.tabStarred.addEventListener("click", () => openDrawer("starred"));
  els.tabDirectory.addEventListener("click", () => openDrawer("directory"));
  els.drawerClose.addEventListener("click", closeDrawer);

  els.drawerFloorFilters.querySelectorAll(".chip-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.drawerFloorFilter = btn.dataset.filterFloor;
      els.drawerFloorFilters.querySelectorAll(".chip-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      renderDrawerList();
    });
  });

  els.btnClearAllStars.addEventListener("click", clearAllStars);

  // Indoor positioning buttons
  els.btnGpsQuick.addEventListener("click", () => {
    if (state.location) {
      focusOnPoint(state.location.floor, state.location.x, state.location.y);
      openGpsPanel();
    } else {
      openGpsPanel();
      startGpsWatch();
    }
  });

  els.btnGpsExpand.addEventListener("click", () => {
    els.gpsPanel.classList.toggle("hidden");
  });
  els.btnGpsCollapse.addEventListener("click", closeGpsPanel);

  els.btnToggleGps.addEventListener("click", () => {
    if (state.gpsWatchId !== null) {
      stopGpsWatch();
      els.gpsDetailStatus.textContent = "GPS 定位已暫停";
    } else {
      startGpsWatch();
    }
  });

  els.btnPickLocation.addEventListener("click", () => {
    closeGpsPanel();
    enterPickerMode();
  });

  els.btnCancelPicker.addEventListener("click", exitPickerMode);

  els.btnToggleDemo.addEventListener("click", () => {
    if (state.demoTimer !== null) {
      stopDemo();
      els.gpsDetailStatus.textContent = "已停止模擬步行";
    } else {
      startDemoWalk();
    }
  });

  els.btnCenterLocation.addEventListener("click", () => {
    if (state.location) {
      focusOnPoint(state.location.floor, state.location.x, state.location.y);
    }
  });

  els.btnClearLocation.addEventListener("click", () => {
    stopDemo();
    stopGpsWatch();
    state.location = null;
    state.gpsAnchors = [];
    saveAnchors();
    saveLastLocation(null);
    els.gpsDetailStatus.textContent = "已清除目前位置與校正資料";
    renderLocationMarker();
    updateLocationUI();
    showToast("已清除定位與校正資料");
  });

  els.btnJumpLocFloor.addEventListener("click", () => {
    if (state.location) {
      focusOnPoint(state.location.floor, state.location.x, state.location.y);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (state.pickingLocation) exitPickerMode();
      else if (state.selectedId) {
        state.selectedId = null;
        renderAllOverlays();
      }
    }
  });

  window.addEventListener("resize", () => {
    clampPan();
    applyTransform();
  });

  /* ================= Helpers & Initialization ================= */
  function escapeHtml(str) {
    return String(str)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function applyUrlCheckIn() {
    const params = new URLSearchParams(window.location.search);
    const locId = params.get("loc");
    if (locId && facilityMap.has(locId)) {
      const fac = facilityMap.get(locId);
      setPosition(fac.floor, fac.x, fac.y, {
        accuracyMeters: 3,
        source: "manual",
        autoPan: true,
        autoSwitchFloor: true,
      });
      selectFacility(fac.id, { pan: true });
      showToast(`已依打卡點位定位於「${fac.name}」`);
      return true;
    }
    const qFloor = Number(params.get("floor"));
    const qx = Number(params.get("x"));
    const qy = Number(params.get("y"));
    if ((qFloor === 1 || qFloor === 2) && Number.isFinite(qx) && Number.isFinite(qy)) {
      setPosition(qFloor, qx, qy, {
        accuracyMeters: 4,
        source: "manual",
        autoPan: true,
        autoSwitchFloor: true,
      });
      return true;
    }
    return false;
  }

  function init() {
    switchFloor(1, { fit: true });
    updateFloorIndicators();

    // Restore last manually checked-in location or apply URL QR checkpoint
    if (!applyUrlCheckIn()) {
      const savedLoc = loadLastLocation();
      if (savedLoc) {
        state.location = savedLoc;
        renderLocationMarker();
        renderOverlayPositions();
      }
    }
    updateLocationUI();
  }

  init();
})();
