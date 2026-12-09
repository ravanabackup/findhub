// ==UserScript==
// @name         Find Hub Battery → GitHub Pages Dashboard
// @namespace    local.findhub.battery.bridge
// @version      1.1.0
// @description  Shares Find Hub battery status with your hosted dashboard using Tampermonkey storage.
// @match        https://www.google.com/android/find*
// @match        https://google.com/android/find*
// @match        https://android.com/find*
// @match        https://www.android.com/find*
// @match        https://ravanabackup.github.io/findhub*
// @run-at       document-idle
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addValueChangeListener
// ==/UserScript==

(() => {
  "use strict";

  const KEY = "findhubBatteryStatus";
  const PERCENT_SELECTOR = ".VLAeBc.Q0DfRb";
  const onDashboard = location.hostname === "ravanabackup.github.io";

  // 1. DASHBOARD TAB LOGIC (runs inside Tampermonkey sandbox where GM_* works)
  if (onDashboard) {
    const $ = id => document.getElementById(id);

    function show(data) {
      if (!data || typeof data.level !== "number" || !$("percent")) return;
      const level = Math.max(0, Math.min(100, Math.round(data.level)));
      $("percent").textContent = level;
      $("fill").style.width = level + "%";
      $("fill").style.background = level <= 15 ? "var(--red)" : level <= 30 ? "var(--amber)" : "var(--green)";
      $("levelText").textContent = level + "%";
      $("state").textContent = data.state || "Status unknown";
      $("stateIcon").textContent = data.state === "Charging" ? "⚡" : "⌁";
      $("updated").textContent = "Updated " + new Date(data.updatedAt || Date.now()).toLocaleTimeString();
      $("freshness").textContent = "Receiving";
      $("connection").className = "pill live";
      $("connection").innerHTML = '<span class="dot"></span>Connected';
      $("info").innerHTML = "<strong>Connected.</strong> Receiving live updates from your Find Hub tab.";
    }

    function markStale() {
      if (!$("connection")) return;
      $("connection").className = "pill";
      $("connection").innerHTML = '<span class="dot"></span>Waiting for sender';
      $("freshness").textContent = "No recent update";
    }

    // Override the page's "Bridge not active" message immediately
    if ($("info")) {
      $("info").innerHTML = "<strong>Bridge active.</strong> Waiting for battery data from your Google Find Hub tab...";
    }

    const initial = GM_getValue(KEY, null);
    if (initial) show(initial);
    GM_addValueChangeListener(KEY, (_key, _old, value) => show(value));

    setInterval(() => {
      const data = GM_getValue(KEY, null);
      if (!data || Date.now() - (data.timestamp || 0) > 90000) markStale();
    }, 5000);

    return;
  }

  // 2. FIND HUB TAB LOGIC (reads battery & writes to GM_setValue)
  function visible(el) {
    if (!el) return false;
    const s = getComputedStyle(el);
    return s.display !== "none" && s.visibility !== "hidden" && el.getClientRects().length > 0;
  }

  function deviceRoot(el) {
    return el.closest('[role="button"],[role="option"],[role="row"],[role="listitem"],li');
  }

  function isSelected(el) {
    const root = deviceRoot(el) || el.parentElement;
    return !!(el.closest('[aria-selected="true"],[aria-pressed="true"],[aria-current],[data-selected="true"]') ||
      (root && (root.getAttribute("aria-selected") === "true" ||
       root.getAttribute("aria-pressed") === "true" ||
       root.hasAttribute("aria-current") ||
       root.getAttribute("data-selected") === "true")));
  }

  function readBattery() {
    let labels = [...document.querySelectorAll(PERCENT_SELECTOR)]
      .filter(el => /^(\d{1,3})\s*%$/.test((el.textContent || "").trim()));
    const visibleLabels = labels.filter(visible);
    if (visibleLabels.length) labels = visibleLabels;
    if (!labels.length) return null;

    const label = labels.find(isSelected) || labels[0];
    const level = Math.min(100, parseInt(label.textContent, 10));
    const root = deviceRoot(label);
    const icons = [...document.querySelectorAll("[data-battery]")];
    let icon = (root && root.querySelector("[data-battery]")) ||
               icons.find(el => deviceRoot(el) === root);

    if (!icon && icons.length) {
      const pool = icons.filter(visible);
      const candidates = pool.length ? pool : icons;
      const a = label.getBoundingClientRect();
      icon = candidates.reduce((best, el) => {
        const r = el.getBoundingClientRect();
        const rb = best.getBoundingClientRect();
        return Math.hypot(a.x - r.x, a.y - r.y) < Math.hypot(a.x - rb.x, a.y - rb.y) ? el : best;
      });
    }

    const raw = String(icon?.getAttribute("data-battery") || "").trim().toLowerCase();
    const aria = String(icon?.getAttribute("aria-label") || "").trim().toLowerCase();
    let state = "Status unknown";
    if (raw.split("-").includes("charging") || /\bcharging\b/.test(aria)) state = "Charging";
    else if (raw.includes("-")) state = "Unplugged";
    else if (/^\d{1,3}$/.test(raw) || aria.startsWith("battery at")) state = "On battery";

    return { level, state, updatedAt: new Date().toISOString(), timestamp: Date.now() };
  }

  let lastSent = "";
  let debounce;
  function publish() {
    const data = readBattery();
    if (!data) return;
    const fingerprint = JSON.stringify({ level: data.level, state: data.state });
    if (fingerprint === lastSent && Date.now() - (GM_getValue(KEY, {}).timestamp || 0) < 12000) return;
    lastSent = fingerprint;
    GM_setValue(KEY, data);
    console.log(`[Find Hub Bridge] Shared ${data.level}% · ${data.state}`);
  }

  const observer = new MutationObserver(() => {
    clearTimeout(debounce);
    debounce = setTimeout(publish, 350);
  });
  observer.observe(document.documentElement, {
    subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: ["data-battery", "aria-label", "aria-selected", "aria-pressed", "class"]
  });
  setInterval(publish, 10000);
  publish();
})();
