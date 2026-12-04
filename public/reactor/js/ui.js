/* BWRX-300 Main Control Room UI Controller
   Orchestrates simulation loop, dials, control rod slider, annunciators, systems panel, and pop-out detail windows */
(function () {
  'use strict';

  const B = window.BWR;
  const C = B.C;
  const clamp = B.clamp;
  const $ = id => document.getElementById(id);

  let simMode = 'guided'; // guided-basic, guided-advanced, free-basic, or free-advanced
  let recoveryActionExpected = 1;
  let guidedRecoveryExpected = 0;
  // Guided (Basic + Advanced) teaches startup and then a SCRAM recovery. Basic Free Play only runs
  // the SCRAM recovery, with flashing targets and short prompts. Advanced Free Play never guides.
  const demoOn = () => !!document.querySelector('.museum[data-demo]');
  const isGuided = () => (simMode === 'guided' || simMode === 'advanced') && !demoOn();
  const hasRecoveryFlow = () => isGuided() || simMode === 'free-basic';
  let guidedScenarioArmed = false;
  let guideToast = '', guideToastUntil = 0, guideWarn = '', guideWarnUntil = 0, guideCameraStep = -1;
  // Guided step 2 wait timers: after lowering lever to 80 or 50, the user waits 10 s for the
  // core to heat before being asked to continue.  The timer starts when rodCmd first reaches
  // the threshold and clears when it moves away.

  let guidedWait80Start = 0;   // performance.now() when rodCmd first reached ≤80
  let guidedWait80Done = false; // true once 10 s elapsed or Tc crosses fast-enough mark
  let guidedWait50Start = 0;
  let guidedWait50Done = false;
  let guidedPressure685Start = 0;
  let guidedFeedwaterTripped = false;

  let S = B.create(null, { mode: simMode });
  S.ctl.rodCmd = 100;
  let icE = 0, icLastT = 0;
  let selectedSub = null;
  let freeWarningSub = null;
  let lastPriorityGrp = null;
  let guidedMalfunctionPanel = null;
  function closeGuidedMalfunctionPanel() {
    if (!guidedMalfunctionPanel) return;
    guidedMalfunctionPanel.remove();
    guidedMalfunctionPanel = null;
  }

  // Setup BroadcastChannel for real-time synchronization with detail window
  let channel = null;
  try {
    channel = new BroadcastChannel('bwrx300_sim_channel');
    channel.onmessage = e => {
      if (e.data && e.data.type === 'REQUEST_STATE') {
        broadcastState();
      }
    };
  } catch (err) {
    console.warn('BroadcastChannel not supported:', err);
  }

  let lastStorageSave = 0;
  function broadcastState() {
    const { rng, ...serializableState } = S;
    if (channel) {
      try {
        channel.postMessage({
          type: 'STATE_UPDATE',
          state: serializableState,
          icE: icE,
          timestamp: performance.now()
        });
      } catch (e) {}
    }
    const now = performance.now();
    if (now - lastStorageSave > 200) {
      lastStorageSave = now;
      try {
        localStorage.setItem('bwrx300_sim_state', JSON.stringify({
          state: serializableState,
          icE: icE,
          ts: Date.now()
        }));
      } catch (e) {}
    }
  }

  /* ---- Feature: Open Detailed View on Second Screen / New Tab ---- */
  let launchMode = '2ndScreen'; // '2ndScreen' or 'newTab'
  let cachedScreens = null;

  async function requestScreenPermission() {
    if ('getScreenDetails' in window) {
      try {
        cachedScreens = await window.getScreenDetails();
        return cachedScreens && cachedScreens.screens && cachedScreens.screens.length > 1;
      } catch (err) {
        console.log('Screen details permission:', err);
      }
    }
    return false;
  }

  // Presentation Display Window Reference for right-hand screen
  let detailWindowRef = null;

  function showPopupBlockedNotice(url, part) {
    const banner = $('popupBlockedBanner');
    const link = $('popupBlockedLink');
    if (banner && link) {
      link.href = url;
      link.textContent = 'Open ' + (part || 'Component').toUpperCase() + ' Detail ↗';
      banner.hidden = false;
    }
  }

  function openDetailWindow(part, options) {
    if (!part) part = 'rpv';
    const keepMainFocus = !!(options && options.keepMainFocus);
    const basePath = window.location.pathname.startsWith('/BWRX_300/') ? '/BWRX_300/' : '/';
    const basicMode = simMode === 'guided' || simMode === 'free-basic' || simMode === 'free-advanced' || simMode === 'free';
    const viewMode = basicMode ? '&view=schematic' : '';
    const stayMainMode = keepMainFocus ? '&stayMain=1' : '';
    const url = basePath + 'detail?part=' + encodeURIComponent(part) + viewMode + stayMainMode;
    const fallbackLink = $('popupBlockedLink');
    if (fallbackLink) fallbackLink.href = basePath + 'detail?part=rpv';
    const winName = 'BWRX300_Presentation_Display';

    // Broadcast navigation message immediately to the open display (if already open)
    if (channel) {
      try {
        channel.postMessage({ type: 'NAVIGATE_PART', part, view: basicMode ? 'schematic' : 'cutaway' });
      } catch (err) {}
    }

    // If detail window is already open on the second display, update it smoothly without opening new windows
    if (detailWindowRef && !detailWindowRef.closed) {
      try {
        detailWindowRef.postMessage({ type: 'NAVIGATE_PART', part: part }, '*');
        if (!keepMainFocus) detailWindowRef.focus();
        return detailWindowRef;
      } catch (e) {}
    }

    // Synchronous execution (NO await! Must execute within active user interaction gesture)
    let win = null;

    const scr = (typeof window !== 'undefined' && window.screen) || {};
    const curX = window.screenLeft !== undefined ? window.screenLeft : (window.screenX || 0);
    const sWidth = scr.width || 1920;
    const isMulti = scr.isExtended || (curX < 0 || curX >= sWidth - 100);

    // Try multi-screen placement if on 2nd screen mode
    if (launchMode === '2ndScreen' && isMulti) {
      const targetLeft = (curX >= 0 && curX < sWidth - 100) ? sWidth : 0;
      const targetW = scr.availWidth || 1280;
      const targetH = scr.availHeight || 860;
      try {
        win = window.open(
          url,
          winName,
          `left=${targetLeft},top=0,width=${targetW},height=${targetH},resizable=yes,scrollbars=yes`
        );
      } catch (e) {}
    }

    // Standard window open with presentation target name
    if (!win) {
      try {
        win = window.open(url, winName);
      } catch (e) {}
    }

    // Fallback to new tab
    if (!win) {
      try {
        win = window.open(url, '_blank');
      } catch (e) {}
    }

    if (win) {
      if (!keepMainFocus) {
        try { win.focus(); } catch (x) {}
      } else {
        try { window.focus(); } catch (x) {}
      }
      detailWindowRef = win;
      const banner = $('popupBlockedBanner');
      if (banner) banner.hidden = true;
    } else {
      showPopupBlockedNotice(url, part);
    }

    return win;
  }

  /* ---- Circular Dials ----
     Each dial is one self-contained SVG: a 240° arc with coloured zones, tick numbers, a small
     bar that slides along the arc to show the current value, and a big digital readout.

     - There's no needle any more. The bar's end points are worked out from the value and written
       straight into the line's x/y attributes, so no rotate() transform is involved and nothing
       (CSS or otherwise) can knock it out of place.
     - The bar eases towards its target each frame, so small wobbles in the physics don't make
       it twitch and big changes sweep smoothly instead of jumping.
     - Bad numbers (NaN, Infinity, before the plant has data) are ignored, and values outside the
       scale park the bar at the end stop.
     - The readout and the small sub-label are only rewritten when the text actually changes.
     - The viewBox leaves room for the outer tick numbers, so none of them get clipped. */
  function mkDial(id, o) {
    const el = $(id);
    if (!el) return { set: () => {} };
    const cx = 100, cy = 82, r = 58;
    const SWEEP = 120; // degrees either side of straight up
    const frac = v => clamp((v - o.min) / (o.max - o.min), 0, 1);
    const ang = v => -SWEEP + 2 * SWEEP * frac(v);
    const pt = (a, rad) => [cx + rad * Math.sin(a * Math.PI / 180), cy - rad * Math.cos(a * Math.PI / 180)];
    const arc = (a1, a2, rad) => {
      const p = pt(a1, rad), q = pt(a2, rad);
      return `M${p[0].toFixed(1)},${p[1].toFixed(1)} A${rad},${rad} 0 ${a2 - a1 > 180 ? 1 : 0} 1 ${q[0].toFixed(1)},${q[1].toFixed(1)}`;
    };

    let s = `<svg viewBox="0 0 200 176" aria-hidden="true">`;
    // Grey background track for the whole scale.
    s += `<path d="${arc(-SWEEP, SWEEP, r)}" fill="none" stroke="#cbd5e1" stroke-width="9" stroke-linecap="round"/>`;
    // Coloured operating zones (green = normal, amber = watch it, red = protection limit).
    o.zones.forEach(z => {
      s += `<path d="${arc(ang(z[0]), ang(z[1]), r)}" fill="none" style="stroke:var(--${z[2]})" stroke-width="9"/>`;
    });
    // Tick marks and their numbers, placed outside the arc so the value bar never covers them.
    o.ticks.forEach(t => {
      const a = ang(t), p = pt(a, r - 6), q = pt(a, r + 6), w = pt(a, r + 19);
      s += `<line x1="${p[0].toFixed(1)}" y1="${p[1].toFixed(1)}" x2="${q[0].toFixed(1)}" y2="${q[1].toFixed(1)}" stroke="#475569" stroke-width="2"/>`;
      s += `<text x="${w[0].toFixed(1)}" y="${(w[1] + 5).toFixed(1)}" text-anchor="middle" style="font:600 14px var(--f-mono);fill:#334155">${t}</text>`;
    });
    // Small blue triangle just inside the arc that marks the grid's target (MWe dial only).
    s += `<polygon class="dial-target" points="" style="fill:#0284c7;display:none"/>`;
    // The value bar: a short, thick line laid across the arc. A white line underneath gives it
    // an outline so it stands out on every zone colour.
    s += `<line class="dial-bar-halo" stroke="#ffffff" stroke-width="10" stroke-linecap="round"/>`;
    s += `<line class="dial-bar" stroke="#0f172a" stroke-width="6" stroke-linecap="round"/>`;
    // Digital readout: the exact value, plus a short line of context under it.
    s += `<rect x="44" y="112" width="112" height="58" rx="8" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1"/>`;
    s += `<text class="v" x="${cx}" y="143" text-anchor="middle" style="font:700 26px var(--f-mono);fill:#0f172a">0</text>`;
    s += `<text class="u" x="${cx}" y="162" text-anchor="middle" style="font:600 13px var(--f-body);fill:#475569"></text>`;
    s += `</svg><div class="lab">${o.label}</div>`;
    el.innerHTML = s;

    const bar = el.querySelector('.dial-bar'), halo = el.querySelector('.dial-bar-halo');
    const mk = el.querySelector('.dial-target'), v = el.querySelector('.v'), u = el.querySelector('.u');
    let shown = null;      // angle the bar is drawn at right now
    let lastTxt = '', lastSub = '', lastMk = null;

    // Put the bar across the arc at angle a: from just inside the track to just outside it.
    const placeBar = a => {
      const p = pt(a, r - 9), q = pt(a, r + 9);
      for (const line of [halo, bar]) {
        if (!line) continue;
        line.setAttribute('x1', p[0].toFixed(2)); line.setAttribute('y1', p[1].toFixed(2));
        line.setAttribute('x2', q[0].toFixed(2)); line.setAttribute('y2', q[1].toFixed(2));
      }
    };
    // Target triangle sits inside the arc and points outwards at the target value. It's kept
    // clear of the value bar's inner edge (r - 9) so the two never overlap.
    const placeTarget = a => {
      const tip = pt(a, r - 13), l = pt(a - 4.5, r - 24), rr = pt(a + 4.5, r - 24);
      mk.setAttribute('points', `${tip[0].toFixed(1)},${tip[1].toFixed(1)} ${l[0].toFixed(1)},${l[1].toFixed(1)} ${rr[0].toFixed(1)},${rr[1].toFixed(1)}`);
    };
    placeBar(-SWEEP); // start at the bottom of the scale until the first reading arrives

    return {
      set(val, txt, sub, marker) {
        if (Number.isFinite(val)) {
          const target = ang(val);
          // First reading: jump straight there. After that, ease 25% of the way per frame
          // (about 0.15 s to settle at 60 fps) and snap once it's within a hair.
          shown = shown == null ? target : shown + (target - shown) * 0.25;
          if (Math.abs(target - shown) < 0.05) shown = target;
          placeBar(shown);
        }
        const t = txt == null ? '' : String(txt);
        if (v && t !== lastTxt) { v.textContent = t; lastTxt = t; }
        const su = sub || '';
        if (u && su !== lastSub) { u.textContent = su; lastSub = su; }
        if (mk) {
          const m = Number.isFinite(marker) ? marker : null;
          if (m !== lastMk) {
            lastMk = m;
            if (m == null) mk.style.display = 'none';
            else { mk.style.display = ''; placeTarget(ang(m)); }
          }
        }
      }
    };
  }

  // Ticks are spaced evenly so their numbers never crowd each other.
  const dP = mkDial('dP', { label: 'Reactor power %', min: 0, max: 120, ticks: [0, 40, 80, 120], zones: [[0, 100, 'green'], [100, 112, 'warn'], [112, 120, 'red']] });
  const dE = mkDial('dE', { label: 'Electric output MWe', min: 0, max: 360, ticks: [0, 120, 240, 360], zones: [[0, 300, 'green']] });
  const dPr = mkDial('dPr', { label: 'Steam pressure MPa', min: 0, max: 10, ticks: [0, 2.5, 5, 7.5, 10], zones: [[6.8, 7.45, 'green'], [7.45, 8.3, 'warn'], [8.3, 10, 'red']] });
  const dL = mkDial('dL', { label: 'Water level %', min: 40, max: 110, ticks: [40, 75, 110], zones: [[40, C.LVL_SCRAM, 'red'], [C.LVL_SCRAM, C.LVL_ALARM, 'warn'], [C.LVL_ALARM, 105, 'green']] });

  /* ---- Vertical Control Rod Insertion Slider ---- */
  const lever = $('lever'), knob = $('knob');
  [[20, '20 FLOOR', 1], [50, '50'], [80, '80'], [100, '100 OFF', 1]].forEach(a => {
    const i = document.createElement('i');
    i.textContent = a[1];
    if (a[2]) i.className = 'k';
    i.style.bottom = `calc(6px + (100% - 12px) * ${a[0] / 100})`;
    $('scale').appendChild(i);
  });
  const lb = document.querySelector('.leverbox-outer > .lab');
  if (lb) lb.textContent = 'Control-rod insertion lever';
  lever.setAttribute('aria-label', 'Control-rod insertion lever, percent inserted');

  const manRods = () => true;
  function showLever(v) {
    v = Math.round(clamp(v, 20, 100));
    knob.style.bottom = `calc(6px + (100% - 12px) * ${v / 100})`;
    knob.textContent = v;
    lever.setAttribute('aria-valuenow', v);
    $('leverVal').textContent = v + ' %';
  }
  function setLever(v) {
    v = Math.round(clamp(v, 20, 100));
    if (S.phase === 'idle' && v < 100) {
      v = 100;
    }
    if (S.phase !== 'idle' && Math.abs(v - S.ctl.rodCmd) >= 5) B.log(S, 'Operator set control rods to ' + v + '% inserted.', 'info');
    S.ctl.rodCmd = v;
    showLever(v);
    if (S.scram && hasRecoveryFlow() && guidedRecoveryExpected === 1) {
      S.guidedRodConfirmed = v >= 100;
      if (S.guidedRodConfirmed && !isGuided()) {
        S.rod = 0;
        S.pw = 0.01;
        guidedRecoveryExpected = 2;
        setGuideToast('✓ Control rods set to 100% insertion. Chain reaction stopped.');
      }
    }
  }
  function fromPointer(e) {
    const r = lever.getBoundingClientRect();
    const fraction = clamp((e.clientY - r.top - 6) / (r.height - 12), 0, 1);
    setLever(100 - 80 * fraction);
  }

  let drag = false;
  lever.addEventListener('pointerdown', e => {
    drag = true;
    lever.setPointerCapture(e.pointerId);
    fromPointer(e);
    lever.style.cursor = 'grabbing';
    e.preventDefault();
  });
  lever.addEventListener('pointermove', e => { if (drag) fromPointer(e); });
  ['pointerup', 'pointercancel'].forEach(t => lever.addEventListener(t, () => {
    drag = false; lever.style.cursor = '';
  }));
  lever.addEventListener('keydown', e => {
    const k = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (k) {
      setLever(S.ctl.rodCmd + k);
      e.preventDefault();
    } else if (e.key === 'Home') {
      setLever(100); e.preventDefault();
    } else if (e.key === 'End') {
      setLever(20); e.preventDefault();
    }
  });
  setLever(100);

  /* ---- Action Cues, Simulation Speed & Fast-Forward Handlers ---- */
  let simSpeed = 1;
  document.querySelectorAll('.speed-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.speed-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      simSpeed = parseFloat(btn.getAttribute('data-speed')) || 1;
    });
  });

  const fastTo100C = () => {
    if (S.phase === 'heatup') {
      if (S.ctl.rodCmd > 80) setLever(80);
      S.Tc = 100.0;
      S.p = 0.12;
      S.rate = 125;
      if (B.log) B.log(S, 'Core heating fast-forwarded to 100 °C: Boiling initiated, steam forming.', 'ok');
    }
  };

  const fastWarmUp = () => {
    if (S.phase === 'heatup') {
      if (S.ctl.rodCmd > 20) setLever(20);
      S.vac = 4.5;
      S.vacT = 0;
      S.ctl.msiv = true;
      S.Tc = 285.2;
      S.p = 6.82;
      S.pth = 104;
      S.pw = 0.12;
      S.rod = 0.8;
      S.ctl.rodCmd = 20;
      S.rate = 110;
      if (B.log) B.log(S, 'Warm-up complete: Operating pressure reached (6.8 MPa). Turbine rolling and syncing to grid!', 'ok');
    }
  };

  const fastToFullPower = () => {
    if (S.phase === 'power') {
      setLever(20);
      simSpeed = 4;
      document.querySelectorAll('.speed-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-speed') === '5'));
      if (B.log) B.log(S, 'Power ramp accelerated: 4x speed engaged until 300 MWe full power.', 'ok');
    }
  };

  const btnFast100C = $('btnFast100C');
  if (btnFast100C) btnFast100C.addEventListener('click', fastTo100C);

  const btnFastHeat = $('btnFastHeat');
  if (btnFastHeat) btnFastHeat.addEventListener('click', fastWarmUp);

  const btnFastFullPower = $('btnFastFullPower');
  if (btnFastFullPower) btnFastFullPower.addEventListener('click', fastToFullPower);

  const cueStartEl = $('cueStart');
  if (cueStartEl) {
    cueStartEl.addEventListener('click', () => {
      const btn = $('start');
      if (btn) btn.click();
    });
  }

  const cueLeverEl = $('cueLever');
  if (cueLeverEl) {
    cueLeverEl.addEventListener('click', () => {
      const P = S.phase;
      if (P === 'heatup') {
        if (S.ctl.rodCmd > 80) {
          setLever(80);
        } else if (S.Tc < 100) {
          fastTo100C();
        } else {
          fastWarmUp();
        }
      } else if (P === 'power') {
        fastToFullPower();
      } else if (P === 'grid') {
        setLever(20);
      }
    });
  }

  /* ---- Plant Systems Panel Controls ---- */
  const el = (tag, cls, txt) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  };
  const press = (b, on) => {
    const v = on ? 'true' : 'false';
    if (b._p !== v) { b._p = v; b.setAttribute('aria-pressed', v); }
  };
  const ctl = () => S.ctl, ups = [];
  const SEG3 = [['off', 'Off'], ['auto', 'Auto'], ['on', 'On']];
  const GROUPS = [
    { name: 'Reactor', rows: [
      { t: 'btns', name: 'Protection', b: [{ l: 'SCRAM', cls: 'danger', fn: () => B.scramNow(S) }, { l: 'ARI', fn: () => B.pressARI(S) }] },
      { t: 'tog', k: 'slc', name: 'Boron injection (on after SCRAM)', sub: 'on / off', txt: ['Off', 'On'], lamp: () => ctl().slc && S.tank > 0 && S.ac } ] },
    { name: 'Steam and condenser', rows: [
      { t: 'tog', k: 'msiv', name: 'Main steam isolation valves', txt: ['Closed', 'Open'], lamp: () => ctl().msiv },
      { t: 'seg', k: 'bypass', name: 'Turbine bypass valves', opts: [['auto', 'Auto'], ['man', 'Manual']], lamp: () => S.qb > 5 },
      { id: 'byMan', t: 'rng', k: 'byMan', name: 'Bypass opening', min: 0, max: 100, step: 5, sc: 1, unit: '%', show: () => ctl().bypass === 'man' },
      { t: 'seg', k: 'cw', name: 'Circulating water pumps', sub: 'lake water', opts: [[0, '0'], [1, '1'], [2, '2'], [3, '3']], lamp: () => S.offsite && S.sea && ctl().cw > 0 },
      { id: 'lakeT', t: 'rng', k: 'lakeT', name: 'Lake Ontario temperature (season)', min: 2, max: 24, step: 1, sc: 1, unit: '°C' },
      { t: 'seg', k: 'ic', name: 'Isolation condenser', opts: [['auto', 'Auto'], ['off', 'Off']], lamp: () => S.icOpen } ] },
    { name: 'Feedwater and level', rows: [
      { t: 'seg', k: 'fwMode', name: 'Feedwater control', opts: [['auto', 'Auto'], ['man', 'Manual']], lamp: () => S.fwNow > 0.02,
        on: v => { if (v === 'man') ctl().fwMan = Math.round(S.fwNow / 1.3 * 100); } },
      { id: 'fwMan', t: 'rng', k: 'fwMan', name: 'Feedwater flow', min: 0, max: 130, step: 5, sc: 1, unit: '%', show: () => ctl().fwMode === 'man' },
      { id: 'lvlSet', t: 'rng', k: 'lvlSet', name: 'Level setpoint', min: 70, max: 110, step: 5, sc: 1, unit: '%', show: () => ctl().fwMode === 'auto' },
      { t: 'tog', k: 'rfpStby', name: 'Standby feedwater pump', txt: ['Off', 'Running'], lamp: () => ctl().rfpStby && S.ac } ] },
    { name: 'Emergency cooling', rows: [
      { t: 'seg', k: 'rcic', name: 'RCIC', sub: 'steam-driven, DC power', opts: SEG3, lamp: () => S.rcicOn && S.batt > 0 && S.p > 0.8 },
      { t: 'seg', k: 'hpcf', name: 'High-pressure injection', sub: 'pump, needs AC', opts: SEG3, lamp: () => S.hpcfOn && S.ac },
      { t: 'seg', k: 'rhr', name: 'RHR mode', sub: 'lake-cooled', opts: [['off', 'Off'], ['pool', 'Pool'], ['sdc', 'Shutdown'], ['lpci', 'LPCI']], lamp: () => S.qrhr > 0 || S.qsdc > 0 || (ctl().rhr === 'lpci' && S.ac && S.p < 1.5) },
      { t: 'tog', k: 'ads', name: 'Open relief valves (ADS)', txt: ['Closed', 'Open'], lamp: () => S.adsOn, alert: 1 },
      { t: 'tog', k: 'alt', name: 'Alternate injection', sub: 'fire engine, below 0.9 MPa', txt: ['Off', 'Pumping'], lamp: () => ctl().alt && S.p < 0.9 } ] },
    { name: 'Containment', rows: [
      { t: 'tog', k: 'vent', name: 'Filtered containment vent', txt: ['Closed', 'Open'], lamp: () => ctl().vent, alert: 1 } ] },
    { name: 'Electric power', rows: [
      { t: 'seg', k: 'edg', name: 'Emergency diesel generators', opts: SEG3, lamp: () => S.edgRun },
      { t: 'tog', k: 'gtg', name: 'Gas turbine / mobile generator', sub: '15 s to start', txt: ['Off', 'Start'], lamp: () => S.gtgRun } ] },
    { name: 'Malfunctions', rows: [
      { t: 'flt', k: 'fw', name: 'Feedwater pump trip', get: () => !S.fwOK },
      { t: 'flt', k: 'turb', name: 'Turbine trip', get: () => S.turbTrip > 0 },
      { t: 'flt', k: 'loop', name: 'Loss of offsite power', get: () => !S.offsite },
      { t: 'flt', k: 'sea', name: 'Loss of lake water', get: () => !S.sea },
      { t: 'flt', k: 'atws', name: 'Rods stick on next scram', get: () => S.atws } ] }
  ];

  const groupBoxes = [];
  GROUPS.forEach((g, gIdx) => {
    const box = el('div', 'grp-collapsible');
    const safeId = 'grp_' + g.name.toLowerCase().replace(/[^a-z0-9]/g, '_');
    box.id = safeId;

    // Collapsible Header
    const hdr = el('div', 'grp-header');
    hdr.tabIndex = 0;
    hdr.setAttribute('role', 'button');

    const titleWrap = el('div', 'grp-title-wrap');
    const chevron = el('span', 'grp-chevron', '▾');
    const title = el('h3', 'grp-title', g.name);
    titleWrap.appendChild(chevron);
    titleWrap.appendChild(title);

    const badge = el('span', 'grp-badge', 'READY');
    badge.id = 'badge_' + safeId;

    hdr.appendChild(titleWrap);
    hdr.appendChild(badge);
    box.appendChild(hdr);

    const body = el('div', 'grp-body');
    box.appendChild(body);

    // Initial collapse: start all collapsed so user has maximum space and zero scrolling
    const isInitiallyCollapsed = true;
    if (isInitiallyCollapsed) {
      box.classList.add('collapsed');
      hdr.setAttribute('aria-expanded', 'false');
    } else {
      hdr.setAttribute('aria-expanded', 'true');
    }

    const toggleGrp = () => {
      const isCol = box.classList.toggle('collapsed');
      hdr.setAttribute('aria-expanded', isCol ? 'false' : 'true');
    };
    hdr.addEventListener('click', toggleGrp);
    const grpSubMap = {
      grp_reactor: 'rpv',
      grp_steam_and_condenser: 'turb',
      grp_feedwater_and_level: 'fw',
      grp_containment: 'containment'
    };
    if (grpSubMap[safeId]) {
      hdr.addEventListener('pointermove', e => showSubTooltip(grpSubMap[safeId], e.clientX, e.clientY));
      hdr.addEventListener('pointerleave', hideSubTooltip);
    }
    hdr.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        toggleGrp();
        e.preventDefault();
      }
    });

    groupBoxes.push(box);
    $('groups').appendChild(box);

    ups.push(() => {
      const h = !!g.free && !S.free;
      if (box.hidden !== h) box.hidden = h;
    });
    g.rows.forEach(r => {
      const row = el('div', 'row'), nm = el('div', 'nm');
      row.dataset.control = r.k || r.name.toLowerCase().replaceAll(' ', '-');
      let lamp = null;
      if (r.lamp) {
        lamp = el('span', 'lamp');
        nm.appendChild(lamp);
      }
      nm.appendChild(el('span', '', r.name));
      if (r.sub) nm.appendChild(el('small', '', r.sub));
      row.appendChild(nm);
      body.appendChild(row);
      let u = () => {};
      if (r.t === 'seg') {
        const seg = el('div', 'seg');
        const bs = r.opts.map(o => {
          const b = el('button', 'act', o[1]);
          b.type = 'button';
          b.addEventListener('click', () => { ctl()[r.k] = o[0]; if (r.on) r.on(o[0]); });
          seg.appendChild(b);
          return [o[0], b];
        });
        row.appendChild(seg);
        u = () => bs.forEach(x => press(x[1], ctl()[r.k] === x[0]));
      } else if (r.t === 'tog') {
        const b = el('button', 'sw' + (r.alert ? ' alert' : ''), r.txt[0]);
        b.type = 'button';
        b.addEventListener('click', () => { if (blockedByGuide(r.k)) return; ctl()[r.k] = !ctl()[r.k]; });
        row.appendChild(b);
        u = () => {
          const on = !!ctl()[r.k];
          press(b, on);
          const t = r.txt[on ? 1 : 0];
          if (b._t !== t) { b._t = t; b.textContent = t; }
        };
      } else if (r.t === 'rng') {
        const w = el('div', 'rng'), inp = el('input'), val = el('span', 'val');
        inp.type = 'range'; inp.id = 'rng_' + r.id; inp.min = r.min; inp.max = r.max; inp.step = r.step;
        inp.setAttribute('aria-label', r.name);
        inp.addEventListener('input', () => { ctl()[r.k] = Number(inp.value) / r.sc; });
        w.appendChild(inp); w.appendChild(val);
        row.appendChild(w);
        u = () => {
          const v = Math.round(ctl()[r.k] * r.sc);
          if (document.activeElement !== inp && inp.value != v) inp.value = v;
          val.textContent = v + ' ' + r.unit;
        };
      } else if (r.t === 'btns') {
        const seg = el('div', 'seg');
        r.b.forEach(x => {
          const b = el('button', 'act ' + (x.cls || ''), x.l);
          b.type = 'button';
          b.addEventListener('click', x.fn);
          seg.appendChild(b);
        });
        row.appendChild(seg);
      } else if (r.t === 'flt') {
        nm.textContent = '';
        const b = el('button', 'sw alert', r.name);
        b.type = 'button';
        if (r.k === 'fw') b.id = 'fault_fw_btn';
        b.addEventListener('click', () => B.inject(S, r.k));
        row.appendChild(b);
        u = () => press(b, r.get());
      }
      ups.push(() => {
        if (r.show) {
          const h = !r.show();
          if (row.hidden !== h) row.hidden = h;
        }
        if (lamp) {
          const on = !!r.lamp();
          if (lamp._o !== on) {
            lamp._o = on;
            lamp.className = 'lamp' + (on ? ' on' : '');
          }
        }
        u();
      });
    });
  });

  let rsM = null;
  ups.push(() => {
    const m = manRods();
    if (rsM !== m) {
      rsM = m;
      const lb = document.querySelector('.leverbox-outer > .lab');
      if (lb) lb.textContent = m ? 'Control rod insertion' : 'Control rod insertion';
      lever.setAttribute('aria-label', 'Control rod insertion, percent inserted');
      const sm = $('leverVal').parentNode.querySelector('small');
      if (sm) sm.textContent = 'rods inserted';
      const sc = $('scale');
      sc.textContent = '';
      [[20, '20 FLOOR', 1], [50, '50'], [80, '80'], [100, '100 OFF', 1]].forEach(a => {
        const i = document.createElement('i');
        i.textContent = a[1];
        if (a[2]) i.className = 'k';
        i.style.bottom = `calc(6px + (100% - 12px) * ${a[0] / 100})`;
        sc.appendChild(i);
      });
      showLever(m ? S.ctl.rodCmd : S.ctl.rodCmd);
    } else if (m && !drag) showLever(S.ctl.rodCmd);
  });

  const MINI = [
    { l: 'Suppression pool', v: () => (S.pT - 30) / 100, t: () => S.pT.toFixed(0) + ' °C', mk: (C.POOL_ALARM - 30) / 100, c: () => S.pT > 100 ? 'red' : S.pT > C.POOL_ALARM ? 'amber' : 'green' },
    { l: 'Containment', v: () => (S.pc - 100) / 500, t: () => S.pc.toFixed(0) + ' kPa', mk: (C.PC_VENT - 100) / 500, c: () => S.pc > C.PC_VENT ? 'red' : S.pc > C.PC_ALARM ? 'amber' : 'green' },
    { l: 'DC battery', v: () => S.batt / 100, t: () => S.batt.toFixed(0) + ' %', c: () => S.batt < 20 ? 'red' : 'green' },
    { l: 'Boron in core', v: () => S.boron, t: () => (S.boron * 100).toFixed(0) + ' %', c: () => 'water' },
    { l: 'SLC tank', v: () => S.tank / 100, t: () => S.tank.toFixed(0) + ' %', c: () => 'amber' }
  ];

  const miniUp = MINI.map(m => {
    const d = el('div', 'bar');
    d.appendChild(el('span', 'lab', m.l));
    const tr = el('span', 'tr'), fl = el('i', 'fl');
    tr.appendChild(fl);
    if (m.mk != null) {
      const k = el('i', 'mk');
      k.style.left = m.mk * 100 + '%';
      tr.appendChild(k);
    }
    const b = el('b');
    d.appendChild(tr);
    d.appendChild(b);
    $('mini').appendChild(d);
    return () => {
      fl.style.width = clamp(m.v(), 0, 1) * 100 + '%';
      fl.style.background = 'var(--' + m.c() + ')';
      b.textContent = m.t();
    };
  });

  /* ---- Annunciator Tiles (FLASHING LIGHTS REMOVED) ---- */
  const TILES = [
    ['REACTOR TRIP', 'red', S => S.scram],
    ['ATWS: RODS STUCK', 'red', S => S.scram && S.atws && !S.ari && S.pw > 0.05],
    ['HIGH POWER', 'red', S => S.pw > 1.05],
    ['HIGH PRESSURE', 'red', S => S.p > 7.8],
    ['LOW LEVEL', 'red', S => S.phase !== 'idle' && S.level < C.LVL_ALARM],
    ['STATION BLACKOUT', 'red', S => !S.ac],
    ['CONTAINMENT PRESSURE', 'red', S => S.pc > C.PC_ALARM],
    ['HEAT-UP RATE', 'amber', S => S.phase === 'heatup' && S.Tc > 35 && S.Tc < 275 && S.rate > C.HEAT_LIM],
    ['FEEDWATER LOST', 'amber', S => !S.fwOK],
    ['TURBINE TRIP', 'amber', S => S.turbTrip > 0],
    ['LOSS OF OFFSITE POWER', 'amber', S => !S.offsite],
    ['LOSS OF LAKE WATER', 'amber', S => !S.sea],
    ['POOL TEMP HIGH', 'amber', S => S.pT > C.POOL_ALARM],
    ['MSIV CLOSED', 'amber', S => !S.ctl.msiv],
    ['RELIEF VALVES OPEN', 'amber', S => S.qsrv > 5],
    ['BYPASS OPEN', 'amber', S => S.qb > 5],
    ['FILTERED VENT OPEN', 'amber', S => S.ctl.vent],
    ['TURBINE ON GRID', 'green', S => S.turbOn && S.turbTrip <= 0],
    ['GRID MATCH', 'green', S => S.phase === 'grid' && S.grace <= 0 && Math.abs(S.mwe - S.disp) <= C.TOL],
    ['DIESELS RUNNING', 'green', S => S.edgRun || S.gtgRun],
    ['SLC INJECTING', 'blue', S => S.ctl.slc && S.tank > 0 && S.ac],
    ['RCIC RUNNING', 'blue', S => S.rcicOn && S.batt > 0 && S.p > 0.8],
    ['HPCF RUNNING', 'blue', S => S.hpcfOn && S.ac],
    ['RHR RUNNING', 'blue', S => S.qrhr > 0 || S.qsdc > 0],
    ['ISOLATION CONDENSER', 'blue', S => S.icOpen],
    ['PASSIVE POOL COOLING', 'blue', S => S.plant === 'nat' && S.scram]
  ];

  const annGrid = $('annGrid');
  const tileEls = TILES.map(t => {
    const d = document.createElement('div');
    d.className = 'tile';
    d.textContent = t[0];
    annGrid.appendChild(d);
    return d;
  });

  /* ---- Header Stages & Text ---- */
  // Plain-English nuclear terms; the tooltip says what each one means.
  const STAGES = [
    ['Go critical', 'The chain reaction starts and the core warms up to operating temperature and pressure.'],
    ['Power ascension', 'Lower control rod insertion through 80%, 50%, and 20% to raise reactor power to 300 MWe.'],
    ['Load following', 'The plant adjusts its output to match what the electricity grid asks for.'],
    ['Shift handover', 'The shift is finished and the plant is handed over in a safe, stable state.']
  ];
  const chips = STAGES.map(([name, hint]) => {
    const d = document.createElement('span');
    d.className = 'chip';
    d.textContent = name;
    d.title = hint;
    $('stages').appendChild(d);
    return d;
  });

  const FACTS = [
    '<b>Natural circulation.</b> The BWRX-300 has no recirculation pumps. Hot water and steam rise up a chimney above the core and cooler water sinks down the outer channel.',
    '<b>Control rods enter from below.</b> Pulling them out raises power, pushing them in lowers it. The plant computer moves them for you when you move the lever.',
    '<b>Self-limiting.</b> Hotter fuel and more steam bubbles both slow the chain reaction, so reactor power tends to settle by itself.',
    '<b>Suppression pool.</b> Steam from relief valves is condensed in a large pool of water, which keeps containment pressure low.',
    '<b>RCIC.</b> A small steam turbine pumps water into the vessel using only decay-heat steam and DC batteries.',
    '<b>Filtered vent.</b> A last-resort vent lets steam out through a water scrubber and metal filter that keep back almost all particulates.',
    '<b>Backup power.</b> Batteries, diesel generators and a gas turbine or mobile generator keep pumps and controls alive when the grid is lost.',
    '<b>Lake water.</b> Darlington sits on Lake Ontario. The condenser and RHR heat exchangers reject their heat to the lake. Losing that supply removes the normal heat sink.',
    '<b>Isolation condenser.</b> It sits in a pool above the containment, higher than the reactor, so steam rises to it by itself and the water drains back down by gravity. No pumps are needed.',
    '<b>Decay heat.</b> After a shutdown the core still gives off about 6% of full power, fading slowly. It must always be removed.'
  ];

  const trims = { alarm: 'alarm', warn: 'warn', ok: 'ok', info: '' };
  const mmss = t => {
    t = Math.floor(t);
    return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
  };
  let lastLogN = -1, maxStage = -1, resultKey = '', confirmT = 0;

  function coach() {
    const P = S.phase;
    let t = '', s = '', step = 'MISSION', stepCls = 'step-normal';
    let showStartCue = false, showLeverCue = false;

    if (P === 'idle') {
      step = 'STEP 1';
      stepCls = 'step-action';
      t = 'PRESS "START PLANT" TO INITIATE CLEAN POWER SEQUENCE';
      s = 'The reactor is cold and in safe standby. Starting it brings the core to a self-sustaining clean reaction.';
      showStartCue = true;
    } else if (P === 'failed') {
      step = 'ALERT';
      stepCls = 'step-alert';
      t = 'PLANT SAFETY TRIP: ' + S.why.toUpperCase();
      s = 'The automatic safety envelope protected the plant. Press RESTART to try again.';
    } else if (P === 'complete') {
      step = 'DONE';
      stepCls = 'step-success';
      t = 'OPERATIONAL SHIFT COMPLETE: 100% CLEAN POWER DELIVERED!';
      s = 'Outstanding work. You navigated grid transients and maintained continuous zero-carbon electricity.';
    } else if (S.scram) {
      step = 'SAFETY';
      stepCls = 'step-alert';
      if (hasRecoveryFlow() && guidedRecoveryExpected === 1) {
        step = 'RECOVERY 1/2';
        t = 'INSERT CONTROL RODS';
        s = 'Click the blinking reactor vessel, then select the glowing control rod insertion button.';
      } else if (hasRecoveryFlow() && guidedRecoveryExpected === 2) {
        step = 'RECOVERY 2/2';
        t = 'INJECT SIMULATED BORON';
        s = S.ctl.slc
          ? `Boron in core: ${(S.boron * 100).toFixed(0)}%. Keep Standby Liquid Control injecting until recovery is ready.`
          : 'Click the blinking boron system, then switch Standby Liquid Control to Injecting.';
      } else if (hasRecoveryFlow() && guidedRecoveryExpected === 3) {
        step = 'RECOVERY READY';
        stepCls = 'step-success';
        t = 'RECOVERY COMPLETE · RESTART WHEN READY';
        s = simMode === 'free-basic'
          ? 'The reactor remains shut down. Press "Reset SCRAM & Resume Free Play" in the recovery panel when you are ready.'
          : 'The reactor remains shut down. Press RESTART PLANT on the operator desk when you are ready.';
      } else if (S.atws && !S.ari && S.pw > 0.05) {
        t = 'RODS STUCK (ATWS): PRESS "ARI" OR INJECT BORON (SLC)';
        s = 'Primary rods encountered resistance. Engage backup pneumatic ARI or inject liquid boron poison.';
      } else if (!S.ac) {
        t = 'OFFSITE POWER LOST: PASSIVE COOLING ACTIVE';
        s = 'The isolation condenser operates automatically by gravity with zero electrical power required.';
      } else if (S.pc > 350) {
        t = 'CONTAINMENT PRESSURE ELEVATED';
        s = 'Passive heat sinks are condensing steam. Engage RHR pool cooling if available.';
      } else {
        t = 'REACTOR SAFELY SHUT DOWN: ' + S.why.toUpperCase();
        s = 'Passive isolation condenser pools are absorbing decay heat by gravity. The plant is inherently safe.';
      }
    } else if (P === 'free') {
      step = 'MANUAL';
      stepCls = 'step-normal';
      t = 'FREE PLAY SIMULATION: OPERATE ANY SYSTEM';
      s = 'Maintain target baseload power with the lever, introduce faults in the systems deck, and observe responses.';
    } else if (P === 'heatup') {
      showLeverCue = true;
      const warmPct = Math.min(100, Math.round(clamp((S.Tc - 30) / (285 - 30) * 100, 0, 100)));
      if (S.rate > C.HEAT_LIM && S.Tc < 275) {
        step = 'ALERT';
        stepCls = 'step-alert';
        t = 'HEATING TOO FAST: INCREASE ROD INSERTION';
        s = 'Keep the Heat-up bar under the orange safety limit mark to protect the steel vessel from thermal stress.';
      } else if (S.ctl.rodCmd > 80) {
        step = 'STEP 2';
        stepCls = 'step-action';
        t = 'STARTUP: LOWER ROD INSERTION TO 80%';
        s = simMode.startsWith('free')
        ? 'Lower control rod insertion to 80%, then continue through 50% and 20%.'
        : 'Lower control rod insertion to 80%, then continue through 50% and 20%.';
      } else {
        step = 'WARMING UP';
        stepCls = 'step-normal';
        t = `CORE WARMING UP: ${S.Tc.toFixed(0)} °C / 285 °C (${warmPct}%) · ${(S.pth || 0).toFixed(0)} MWt`;
        s = S.Tc < 100
          ? `Core is actively heating (~${(S.rate || 0).toFixed(0)} °C/h). Water boils at 100 °C to pressurize vessel. Click "⏩ Fast-Forward" to skip the wait!`
          : `Water is boiling! Steam pressure: ${S.p.toFixed(1)} / 6.8 MPa. Turbine rolls automatically once pressure hits 6.8 MPa. (Click "⏩ Fast-Forward" to skip).`;
      }
    } else if (P === 'power') {
      step = 'STEP 3';
      stepCls = 'step-action';
      showLeverCue = true;
      t = 'TURBINE ON GRID: HOLD 20% ROD INSERTION';
      s = 'The generator is synchronized to the Ontario grid. Hold the operating floor at 20% insertion for 300 MWe.';
    } else if (P === 'grid') {
      if (!S.fwOK) {
        step = 'ALERT';
        stepCls = 'step-alert';
        t = 'FEEDWATER PUMP TRIPPED: INSERT RODS TO 45%';
        s = 'Water level is falling. Increase control rod insertion to 45% or more so less water boils away.';
      } else if (S.ev.tu === 1) {
        step = 'ALERT';
        stepCls = 'step-alert';
        t = 'GRID FREQUENCY EMERGENCY: REDUCE POWER BELOW 25%';
        s = `Turbine trips in ${Math.max(0, Math.ceil(S.tuWarn + 12 - S.g))} s. Increase control rod insertion above 20%.`;
      } else if (S.ev.tu === 2) {
        step = 'BYPASS';
        stepCls = 'step-alert';
        t = 'TURBINE OFFLINE: STEAM DIRECTED TO MAIN CONDENSER';
        s = 'Steam bypass valves are open and dumping steam directly into the condenser. Maintain low power.';
      } else {
        step = 'ONLINE';
        stepCls = 'step-success';
        t = `ONTARIO GRID DISPATCH TARGET: ${S.disp} MWe`;
        s = 'Align power output with the target marker on the electrical dial to satisfy grid demand.';
      }
    }
    if (!S.scram && ['heatup', 'power', 'free', 'grid'].includes(P)) {
      t = 'MANUAL ROD CONTROL: DIRECT BLADE POSITIONING';
      s = `Rods are ${Math.round(clamp(100 - S.rod * 80, 20, 100))}% inserted. Power is ${(S.pw * 100).toFixed(S.pw < 0.1 ? 2 : 1)}%. Move in small steps and allow natural circulation thermal delays.`;
    }

    const pill = $('missionStepPill');
    if (pill) {
      pill.textContent = step;
      pill.className = 'mission-step-pill ' + stepCls;
    }
    const cueStart = $('cueStart'), cueLever = $('cueLever');
    const guidedMode = isGuided();
    const freePlay = simMode.startsWith('free');
    if (cueStart) cueStart.style.display = showStartCue && !guidedMode && !freePlay ? 'block' : 'none';
    if (cueLever) {
      cueLever.style.display = showLeverCue && !guidedMode && !freePlay ? 'block' : 'none';
      if (P === 'heatup') {
        const warmPct = Math.min(100, Math.round(clamp((S.Tc - 30) / (285 - 30) * 100, 0, 100)));
        if (S.ctl.rodCmd > 80) {
          cueLever.textContent = '👉 LOWER INSERTION TO 80%';
          cueLever.style.background = '#0284c7';
        } else if (S.rate > C.HEAT_LIM && S.Tc < 275) {
          cueLever.textContent = '⚠️ TOO FAST: INCREASE INSERTION';
          cueLever.style.background = '#ea580c';
        } else {
          cueLever.textContent = `⏳ WARMING UP: ${S.Tc.toFixed(0)} °C (${warmPct}%) · CLICK FOR FAST ⏩`;
          cueLever.style.background = '#0284c7';
        }
      } else if (P === 'power') {
        cueLever.textContent = '⚡ NOW SLIDE UP TO 100%';
        cueLever.style.background = '#0284c7';
      } else if (P === 'grid') {
        cueLever.textContent = `🎯 MATCH GRID: ${S.disp} MWe`;
        cueLever.style.background = '#0284c7';
      }
    }

    // In Guided mode, point directly at the live control instead of showing a text prompt.
    // During the 10-second wait at 80% or 50% insertion the lever should not flash.
    const waitingAtThreshold = P === 'heatup' && (
      (S.ctl.rodCmd <= 80 && S.ctl.rodCmd > 50 && !guidedWait80Done) ||
      (S.ctl.rodCmd <= 50 && S.ctl.rodCmd > 20 && !guidedWait50Done)
    );
    const leverTarget = guidedMode && (
      (S.scram && guidedRecoveryExpected === 1) ||
      (P === 'heatup' && !waitingAtThreshold && S.ctl.rodCmd > 20) ||
      P === 'power' ||
      (P === 'grid' && S.fwOK && (S.ev.tu > 0 || Math.abs(S.mwe - S.disp) > 8))
    );
    document.querySelector('.leverbox-outer')?.classList.toggle('guided-required', leverTarget);
    const warmupSkip = guidedMode && P === 'heatup' && S.ctl.rodCmd <= 20 && S.rate <= C.HEAT_LIM && S.Tc < 275;
    $('btnFast100C')?.classList.toggle('guided-required', warmupSkip && S.Tc < 100);
    $('btnFastHeat')?.classList.toggle('guided-required', warmupSkip);
    $('btnFastFullPower')?.classList.toggle('guided-required', guidedMode && P === 'power');

    const barWrap = $('warmupBarWrap');
    const bar = $('warmupProgressBar');
    const btnFast100 = $('btnFast100C');
    const btnFast = $('btnFastHeat');
    const btnFastFull = $('btnFastFullPower');

    if (P === 'heatup' && S.ctl.rodCmd <= 20) {
      if (barWrap) barWrap.style.display = 'block';
      if (btnFast100) btnFast100.style.display = S.Tc < 100 ? 'inline-block' : 'none';
      if (btnFast) btnFast.style.display = 'inline-block';
      if (btnFastFull) btnFastFull.style.display = 'none';
      const warmPct = Math.min(100, Math.round(clamp((S.Tc - 30) / (285 - 30) * 100, 0, 100)));
      if (bar) bar.style.width = warmPct + '%';
    } else if (P === 'power') {
      if (barWrap) barWrap.style.display = 'none';
      if (btnFast100) btnFast100.style.display = 'none';
      if (btnFast) btnFast.style.display = 'none';
      if (btnFastFull) btnFastFull.style.display = 'inline-block';
    } else {
      if (barWrap) barWrap.style.display = 'none';
      if (btnFast100) btnFast100.style.display = 'none';
      if (btnFast) btnFast.style.display = 'none';
      if (btnFastFull) btnFastFull.style.display = 'none';
    }

    $('coachT').textContent = t;
    $('coachS').textContent = s;

    // Guided Mode Scenario Progress Tracker & Subsystem Prioritization
    const gRow = $('guidedProgressRow');
    const gLab = $('guidedStepLabel');
    const gFill = $('guidedProgressFill');
    let gStep = 1;
    if (P === 'heatup') gStep = S.ctl.rodCmd > 80 ? 2 : S.ctl.rodCmd > 50 ? 2 : S.ctl.rodCmd > 20 ? 2 : 3;
    else if (P === 'power') gStep = 3;
    else if (P === 'grid') gStep = S.ev.tu > 0 ? 5 : 4;
    else if (P === 'complete') gStep = 5;

    // Basic and Advanced are both guided runs, so both show the step progress bar.
    if (gRow) gRow.style.display = simMode.startsWith('free') ? 'none' : 'flex';
    if (gLab) gLab.textContent = P === 'complete' ? 'Scenario Complete (5 of 5)' : `Scenario Progress: Step ${gStep} of 5`;
    if (gFill) gFill.style.width = (P === 'complete' ? 100 : gStep * 20) + '%';

    let priorityGrp = null;
    let prioritySub = null;
    // Guided prioritisation (highlighting what to look at next) applies to Basic and Advanced.
    if (!simMode.startsWith('free') && P !== 'idle' && P !== 'complete' && P !== 'failed') {
      if (S.scram && guidedRecoveryExpected === 1) {
        priorityGrp = 'grp_reactor'; prioritySub = 'rpv';
      } else if (S.scram && guidedRecoveryExpected === 2) {
        priorityGrp = 'grp_reactor'; prioritySub = 'boron';
      } else if (S.scram && S.atws && !S.ari) {
        priorityGrp = 'grp_reactor'; prioritySub = 'boron';
      } else if (S.scram && !S.ac) {
        priorityGrp = 'grp_electric_power'; prioritySub = null;
      } else if (P === 'grid' && !S.fwOK) {
        priorityGrp = 'grp_feedwater_and_level'; prioritySub = 'fw';
      } else if (P === 'grid' && (S.ev.tu === 1 || S.ev.tu === 2)) {
        priorityGrp = 'grp_steam_and_condenser'; prioritySub = 'turb';
      }
    }
    applyGuidedPrioritization(priorityGrp, prioritySub);
  }

  /* ---- Guided Mode Prioritization & Contextual Subsystem Inspector ---- */
  function applyGuidedPrioritization(priorityGrp, prioritySub) {
    const container = $('groups');
    if (!container) return;
    groupBoxes.forEach(box => {
      const isPrio = priorityGrp && box.id === priorityGrp;
      box.classList.toggle('guided-priority', !!isPrio);
    });
    if (priorityGrp && priorityGrp !== lastPriorityGrp) {
      const targetBox = $(priorityGrp);
      if (targetBox) {
        container.prepend(targetBox);
        targetBox.classList.remove('collapsed');
        const h = targetBox.querySelector('.grp-header');
        if (h) h.setAttribute('aria-expanded', 'true');
      }
    } else if (!priorityGrp && lastPriorityGrp) {
      groupBoxes.forEach(box => container.appendChild(box));
    }
    lastPriorityGrp = priorityGrp;
    if (!S.scram) p3cam.guidedTarget = prioritySub || null;

    document.querySelectorAll('#mimic .schem-sub').forEach(el => {
      el.classList.toggle('guided-target', !!(prioritySub && el.dataset.sub === prioritySub));
    });
  }

  const SUBSYSTEMS = {
    rpv: {
      title: 'Reactor Pressure Vessel (RPV)',
      detailPart: 'rpv',
      groupId: 'grp_reactor',
      badge: S => S.scram ? { text: 'SCRAMMED', cls: 'danger' } : S.pw > 0.05 ? { text: `${(S.pw * 100).toFixed(0)}% PWR`, cls: 'ok' } : { text: 'STANDBY', cls: '' },
      stats: S => [
        ['Thermal Power', `${S.pth.toFixed(0)} MWt`],
        ['RPV Pressure', `${S.p.toFixed(2)} MPa`],
        ['Core Temp', `${S.Tc.toFixed(0)} °C`],
        ['Control Rods', `${Math.round(clamp(100 - S.rod * 80, 20, 100))}% In`]
      ],
      desc: (S, adv) => adv
        ? 'Tall natural-circulation boiling water reactor vessel (870 MWt) housing 240 fuel assemblies, a tall chimney riser for buoyancy-driven core flow without recirculation pumps, cyclone steam separators, steam dryer, and 57 bottom-entry Fine-Motion Control Rod Drives (FMCRDs).'
        : 'The heart of the BWRX-300. Water boils around the fuel rods and rises naturally up the tall chimney—no big circulation pumps are needed!',
      role: 'Generates clean steam at ~7.2 MPa while maintaining core cooling via natural circulation.',
      controls: ['SCRAM_ARI', 'INSERT_RODS', 'slc', 'fault:atws']
    },
    boron: {
      title: 'Boron Injection (SLC)',
      detailPart: 'rpv',
      groupId: 'grp_reactor',
      badge: S => S.ctl.slc && S.tank > 0 && S.ac ? { text: 'INJECTING', cls: 'warn' } : { text: `TANK ${S.tank.toFixed(0)}%`, cls: '' },
      stats: S => [
        ['Boron in Core', `${(S.boron * 100).toFixed(0)}%`],
        ['SLC Tank Level', `${S.tank.toFixed(0)}%`],
        ['AC Power', S.ac ? 'Available' : 'Lost'],
        ['Boron Injection', S.ctl.slc ? 'ON' : 'STANDBY']
      ],
      desc: (S, adv) => adv
        ? 'Standby Liquid Control (SLC) injects concentrated sodium pentaborate neutron poison into the lower plenum/core region as a diverse backup shutdown system during an Anticipated Transient Without Scram (ATWS). RWCU gradually filters boron out.'
        : 'A backup chemical shutdown system. If control rods ever get stuck, injecting boron absorbs neutrons and safely stops the nuclear reaction.',
      role: 'Provides diverse reactivity shutdown independent of control rods; cleared afterward by Reactor Water Cleanup (RWCU).',
      controls: ['slc', 'SCRAM_ARI', 'fault:atws']
    },
    ic: {
      title: 'Isolation Condenser (IC)',
      detailPart: 'ic',
      groupId: 'grp_steam_and_condenser',
      badge: S => S.icOpen ? { text: `ACTIVE · ${S.qic.toFixed(0)} MW`, cls: 'ok' } : { text: S.ctl.ic === 'off' ? 'ISOLATED' : 'PASSIVE READY', cls: '' },
      stats: S => [
        ['Heat Removal', `${S.qic.toFixed(0)} MWt`],
        ['IC Trains', '3 Passive'],
        ['Gravity Sink', '7 Days'],
        ['Valve State', S.icOpen ? 'Open' : 'Standby']
      ],
      desc: (S, adv) => adv
        ? 'Three independent passive heat exchanger trains submerged in an open, atmospheric-vented water pool above containment. On high RPV pressure or isolation, steam rises into the tube bundles, condenses, and drains back to the RPV by gravity—requiring zero AC power or pumps.'
        : 'A passive safety cooling system sitting in a big water pool on the roof. If the reactor isolates or loses power, steam rises up, cools into water, and drains back down by gravity alone.',
      role: 'Removes decay heat passively for 7 days without electricity or operator intervention.',
      controls: ['ic', 'rcic', 'hpcf', 'ads']
    },
    turb: {
      title: 'Turbine-Generator & Steam',
      detailPart: 'turb',
      groupId: 'grp_steam_and_condenser',
      badge: S => S.turbOn && S.turbTrip <= 0 ? { text: `${S.mwe.toFixed(0)} MWe ONLINE`, cls: 'ok' } : S.turbTrip > 0 ? { text: 'TRIPPED', cls: 'danger' } : { text: 'OFFLINE', cls: '' },
      stats: S => [
        ['Electric Output', `${S.mwe.toFixed(0)} MWe`],
        ['Homes Powered', `~${Math.round(Math.max(0, S.mwe) * 1000).toLocaleString()}`],
        ['Rotor Speed', `${S.rpm.toFixed(0)} RPM`],
        ['MSIVs', S.ctl.msiv ? 'Open' : 'Closed']
      ],
      desc: (S, adv) => adv
        ? 'Saturated steam (~7.2 MPa) flows through Main Steam Isolation Valves (MSIVs), stop/governor valves, a High-Pressure turbine, Moisture Separator Reheater (MSR), and dual Low-Pressure turbines driving a 300 MWe synchronous generator. Bypass valves dump excess steam to the condenser.'
        : 'Uses steam from the reactor to spin a multi-stage turbine and generator, producing up to 300 MWe of clean electricity—enough for ~300,000 homes.',
      role: 'Converts reactor thermal energy into grid electricity and regulates reactor pressure via governor and bypass valves.',
      controls: ['msiv', 'bypass', 'byMan', 'fault:turb']
    },
    cond: {
      title: 'Main Condenser & Lake Cooling',
      detailPart: 'cond',
      groupId: 'grp_steam_and_condenser',
      badge: S => !S.sea ? { text: 'NO LAKE WATER', cls: 'danger' } : S.ctl.cw > 0 ? { text: `${S.ctl.cw} CW PUMPS`, cls: 'ok' } : { text: 'CW OFF', cls: 'warn' },
      stats: S => [
        ['Condenser Vac', `${S.vac.toFixed(1)} kPa`],
        ['Lake Intake', `${S.ctl.lakeT} °C`],
        ['Heat Rejected', `${(0.652 * S.qt + S.qb).toFixed(0)} MW`],
        ['CW Pumps', `${S.ctl.cw} / 3`]
      ],
      desc: (S, adv) => adv
        ? 'Maintains deep vacuum (~4–6 kPa) to maximize LP turbine efficiency by condensing exhaust and bypass steam on titanium/stainless tube bundles cooled by Lake Ontario circulating water (CW) pumps.'
        : 'Cools used steam back into pure water using a closed loop of Lake Ontario water so it can be pumped back to the reactor.',
      role: 'Acts as the normal plant heat sink and recovers condensed water for the feedwater cycle.',
      controls: ['cw', 'lakeT', 'fault:sea']
    },
    fw: {
      title: 'Feedwater & Level Control',
      detailPart: null,
      groupId: 'grp_feedwater_and_level',
      badge: S => !S.fwOK ? { text: 'PUMP TRIP', cls: 'danger' } : S.fwNow > 0.02 ? { text: `${(S.fwNow * 100).toFixed(0)}% FLOW`, cls: 'ok' } : { text: 'STANDBY', cls: '' },
      stats: S => [
        ['Water Level', `${S.level.toFixed(0)}% (${(14.2 * S.level / 100).toFixed(1)} m)`],
        ['Feed Flow', `${(S.fwNow * 100).toFixed(0)}%`],
        ['Main Pump', S.fwOK ? 'Normal' : 'Tripped'],
        ['Standby RFP', S.ctl.rfpStby ? 'Running' : 'Off']
      ],
      desc: (S, adv) => adv
        ? 'Condensate and high-pressure reactor feedwater pumps return preheated water through the feedwater check valve and sparger into the RPV downcomer to maintain core submergence and level setpoint.'
        : 'Pumps cooled, condensed water back into the reactor vessel to keep the nuclear fuel safely covered at the right water level.',
      role: 'Balances steam leaving the vessel with incoming water to maintain safe reactor water level.',
      controls: ['fwMode', 'fwMan', 'lvlSet', 'rfpStby', 'rcic', 'hpcf', 'fault:fw']
    },
    containment: {
      title: 'Containment & Suppression Pool',
      detailPart: null,
      groupId: 'grp_containment',
      badge: S => S.pc > C.PC_ALARM ? { text: `${S.pc.toFixed(0)} kPa HIGH`, cls: 'danger' } : { text: `${S.pc.toFixed(0)} kPa`, cls: 'ok' },
      stats: S => [
        ['Cont. Pressure', `${S.pc.toFixed(0)} kPa`],
        ['Pool Temp', `${S.pT.toFixed(0)} °C`],
        ['SRV / ADS', S.srv || S.adsOn ? 'Relieving' : 'Closed'],
        ['Filtered Vent', S.ctl.vent ? 'Open' : 'Closed']
      ],
      desc: (S, adv) => adv
        ? 'Compact steel containment vessel surrounded by a water-filled reactor building pool. Safety Relief Valves (SRVs) and ADS discharge into the suppression pool to quench steam. A filtered containment vent protects integrity under extreme overpressure.'
        : 'A thick steel barrier around the reactor with a large suppression pool at the bottom that safely absorbs steam if relief valves ever open.',
      role: 'Provides the primary pressure-retaining safety barrier and emergency steam condensation sink.',
      controls: ['rhr', 'ads', 'vent', 'alt']
    }
  };

  function findRowDef(key) {
    for (const g of GROUPS) {
      for (const r of g.rows) {
        if (r.k === key) return r;
      }
    }
    return null;
  }

  function renderInspectorControls(sub) {
    const box = $('insControls');
    if (!box) return;
    box.innerHTML = '';
    if (!sub || !sub.controls) return;
    sub.controls.forEach(key => {
      if (key.startsWith('fault:')) {
        if (!S.free) return;
        const fault = GROUPS.flatMap(group => group.rows).find(row => row.t === 'flt' && row.k === key.slice(6));
        if (!fault) return;
        const row = el('div', 'row'), nm = el('div', 'nm');
        nm.appendChild(el('span', '', 'Fault simulation'));
        row.appendChild(nm);
        const button = el('button', 'sw alert', fault.name);
        button.type = 'button';
        press(button, fault.get());
        button.addEventListener('click', () => { B.inject(S, fault.k); renderInspector(true); });
        row.appendChild(button); box.appendChild(row);
        return;
      }
      if (key === 'INSERT_RODS') {
        const row = el('div', 'row'), nm = el('div', 'nm');
        nm.appendChild(el('span', '', 'Control rod insertion'));
        row.appendChild(nm);
        const required = hasRecoveryFlow() && !isGuided() && guidedRecoveryExpected === 1 && S.scram;
        const button = el('button', 'act highlight' + (required ? ' guided-required' : ''), 'Insert control rods');
        button.type = 'button'; button.disabled = !S.scram;
        button.setAttribute('aria-describedby', 'insDesc');
        button.addEventListener('click', () => {
          if (!S.scram) return;
          if (isGuided() && guidedRecoveryExpected === 1) {
            setGuideWarn('Use the control rod lever to confirm 100% insertion.');
            return;
          }
          S.ari = true; S.atws = false; S.rod = 0; S.pw = 0.01;
          S.ctl.rodCmd = 100;
          setLever(100);
          S.guidedRodConfirmed = true;
          if (hasRecoveryFlow()) guidedRecoveryExpected = 2;
          B.log(S, 'Simulated control rods inserted; core power is subcritical.', 'ok');
          renderInspector(true);
        });
        row.appendChild(button); box.appendChild(row);
        return;
      }
      if (key === 'SCRAM_ARI') {
        const row = el('div', 'row');
        row.appendChild(el('div', 'nm', 'Protection'));
        const seg = el('div', 'seg');
        const b1 = el('button', 'act danger', 'SCRAM'); b1.type = 'button'; b1.onclick = () => B.scramNow(S);
        const b2 = el('button', 'act', 'ARI'); b2.type = 'button'; b2.onclick = () => B.pressARI(S);
        seg.appendChild(b1); seg.appendChild(b2);
        row.appendChild(seg);
        box.appendChild(row);
        return;
      }
      const r = findRowDef(key);
      if (!r) return;
      if (r.show && !r.show()) return;
      const row = el('div', 'row');
      const isGuidedAction = hasRecoveryFlow() && S.scram && guidedRecoveryExpected === 2 && key === 'slc';
      const needsFeedwaterRecoveryControl = isGuided() && S.phase === 'grid' && !S.fwOK && !S.scram && key === 'rfpStby';
      const nm = el('div', 'nm');
      nm.appendChild(el('span', '', r.name));
      row.appendChild(nm);
      if (r.t === 'seg') {
        const seg = el('div', 'seg');
        r.opts.forEach(o => {
          const b = el('button', 'act', o[1]); b.type = 'button';
          press(b, ctl()[r.k] === o[0]);
        b.onclick = () => { ctl()[r.k] = o[0]; if (r.on) r.on(o[0]); renderInspector(true); };
          seg.appendChild(b);
        });
        row.appendChild(seg);
      } else if (r.t === 'tog') {
        const on = !!ctl()[r.k];
        const b = el('button', 'sw' + (r.alert ? ' alert' : ''), r.txt[on ? 1 : 0]); b.type = 'button';
        if (isGuidedAction || needsFeedwaterRecoveryControl) b.classList.add('guided-required');
        press(b, on);
        b.onclick = () => { if (blockedByGuide(r.k)) return; ctl()[r.k] = !ctl()[r.k]; renderInspector(true); };
        row.appendChild(b);
      } else if (r.t === 'rng') {
        const w = el('div', 'rng'), inp = el('input'), val = el('span', 'val');
        inp.type = 'range'; inp.min = r.min; inp.max = r.max; inp.step = r.step;
        inp.value = Math.round(ctl()[r.k] * r.sc);
        val.textContent = inp.value + ' ' + r.unit;
        inp.oninput = () => { ctl()[r.k] = Number(inp.value) / r.sc; val.textContent = inp.value + ' ' + r.unit; };
        w.appendChild(inp); w.appendChild(val);
        row.appendChild(w);
      }
      box.appendChild(row);
    });
  }

  function renderInspector(triggerFlash) {
    const panel = $('subInspector');
    if (!panel) return;
    if (!selectedSub || !SUBSYSTEMS[selectedSub]) {
      panel.hidden = true;
      return;
    }
    const sub = SUBSYSTEMS[selectedSub];
    panel.hidden = false;
    $('insTitle').textContent = sub.title;
    const b = sub.badge(S);
    const badgeEl = $('insBadge');
    badgeEl.textContent = b.text;
    badgeEl.className = 'sub-ins-badge ' + (b.cls || '');

    if (triggerFlash) {
      const hdr = $('insHeader');
      hdr.classList.remove('pulse-flash');
      void hdr.offsetWidth;
      hdr.classList.add('pulse-flash');
      renderInspectorControls(sub);
    }

    const statsEl = $('insStats');
    statsEl.innerHTML = sub.stats(S).map(st => `<div class="sub-stat-chip"><span>${st[0]}</span><b>${st[1]}</b></div>`).join('');
    $('insDesc').textContent = sub.desc(S, simMode !== 'guided');
    $('insRole').textContent = 'Plant Role: ' + sub.role;

    const btnDet = $('insOpenDetail');
    if (btnDet) {
      const isBasic2d = (simMode === 'guided' || simMode === 'free-basic')
        && document.querySelector('.canvas-wrap')?.getAttribute('data-plant-mode') === '2d';
      btnDet.hidden = !sub.detailPart || isBasic2d;
      btnDet.onclick = () => openDetailWindow(sub.detailPart);
    }
  }

  function selectSubsystem(subId) {
    // During a recovery step, tell the operator when they open something that is not the flashing target.
    if (subId && hasRecoveryFlow() && S.scram && (guidedRecoveryExpected === 1 || guidedRecoveryExpected === 2)) {
      const want = guidedRecoveryExpected === 1 ? 'rpv' : 'boron';
      if (guidedRecoveryExpected === 1 && isGuided()) setGuideWarn('First move the control rod lever to 100% insertion.');
      else if (subId !== want) setGuideWarn(`That is not the one. Click the flashing ${want === 'rpv' ? 'reactor vessel' : 'boron system'}.`);
    }
    selectedSub = (selectedSub === subId) ? null : subId;
    p3cam.selected = selectedSub;
    document.querySelectorAll('#mimic .schem-sub').forEach(el => {
      el.classList.toggle('selected', el.dataset.sub === selectedSub);
    });
    renderInspector(true);
  }

  const insCloseBtn = $('insClose');
  if (insCloseBtn) insCloseBtn.addEventListener('click', () => selectSubsystem(null));

  function showSubTooltip(subId, clientX, clientY) {
    const tt = $('subTooltip');
    if (!tt || !subId || !SUBSYSTEMS[subId]) return;
    const sub = SUBSYSTEMS[subId];
    const b = sub.badge(S);
    const sLine = sub.stats(S).slice(0, 2).map(x => `${x[0]}: ${x[1]}`).join(' · ');
    tt.innerHTML = `<b>${sub.title}</b><div class="tt-status">${b.text}</div><div>${sLine}</div>`;
    tt.hidden = false;
    const x = Math.min(window.innerWidth - 265, clientX + 14);
    const y = Math.min(window.innerHeight - 100, clientY + 14);
    tt.style.left = Math.max(8, x) + 'px';
    tt.style.top = Math.max(8, y) + 'px';
  }
  function hideSubTooltip() {
    const tt = $('subTooltip');
    if (tt) tt.hidden = true;
  }

  function updateScramRecovery() {
    const panel = $('scramRecoveryPanel');
    if (!panel) return;
    // The recovery panel belongs to Free Play. Advanced Free Play never trips, and Basic Free Play
    // keeps it hidden until both recovery actions are done so it does not hide the flashing targets.
    const holdBack = simMode === 'free-basic' && guidedRecoveryExpected > 0 && guidedRecoveryExpected < 3;
    if (!(S.free && S.scram && S.phase !== 'failed') || holdBack) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    const whyMap = {
      'High steam pressure': 'Steam generation exceeded turbine + bypass capacity, raising RPV pressure above 8.3 MPa.',
      'Low reactor water level': 'Water level dropped below 62% due to insufficient feedwater or injection.',
      'High reactor power': 'Neutron flux exceeded 112% rated thermal power.',
      'Feedwater pump trip': 'Feedwater pump trip triggered protective SCRAM and turbine shutdown.',
      'Loss of offsite power': 'Offsite grid connection was lost; AC buses switched to emergency power.',
      'Manual scram by operator': 'Manual SCRAM initiated by operator.'
    };
    $('scramRecWhy').textContent = (whyMap[S.why] || S.why) + (S.atws && !S.ari ? ' (ATWS: Control rods failed to insert — press ARI or inject Boron!)' : '');
    $('scramRecStatus').textContent = `Decay Heat: ${(S.h * C.MWT).toFixed(0)} MWt · P: ${S.p.toFixed(2)} MPa · Lvl: ${S.level.toFixed(0)}% · IC: ${S.icOpen ? S.qic.toFixed(0) + ' MW' : 'Standby'} · Boron: ${(S.boron * 100).toFixed(0)}%`;

    const st = B.scramRecoveryStatus(S);
    const chk = (ok, label) => `<div class="scram-chk ${ok ? 'ok' : ''}">${ok ? '✓' : '○'} ${label}</div>`;
    $('scramRecChecks').innerHTML = [
      chk(st.shutdownOK, 'Core Shutdown / Rods In'),
      chk(st.levelOK, 'Water Level ≥ 75%'),
      chk(st.pressureOK, 'Pressure < 8.0 MPa'),
      chk(st.powerOK, 'AC Power Available'),
      chk(st.feedOK, 'Feedwater / Inj Ready')
    ].join('');
    const btnRec = $('btnScramRecover');
    if (btnRec) btnRec.disabled = !st.ready;
  }

  const btnScramRec = $('btnScramRecover');
  if (btnScramRec) btnScramRec.addEventListener('click', () => { B.recoverScram(S); });
  const btnScramReset = $('btnScramFullReset');
  if (btnScramReset) btnScramReset.addEventListener('click', () => { newIdle(); });
  const scramRecMin = $('scramRecMin');
  if (scramRecMin) scramRecMin.addEventListener('click', () => {
    const b = $('scramRecBody');
    if (b) { b.hidden = !b.hidden; scramRecMin.textContent = b.hidden ? '▸' : '▾'; }
  });

  function result() {
    updateScramRecovery();
    const P = S.phase, box = $('result');
    if (isGuided() && guidedRecoveryExpected > 0) { box.hidden = true; resultKey = ''; return; }
    // In Free Play, SCRAM does NOT end the session or show the restart overlay
    if (S.free && P === 'tripped') { box.hidden = true; resultKey = ''; return; }
    if (P !== 'tripped' && P !== 'complete' && P !== 'failed') { box.hidden = true; resultKey = ''; return; }
    if (P === 'tripped' && S.tripT < 2) { box.hidden = true; return; }
    const key = P + S.logN;
    if (key === resultKey) {
      const l = $('live');
      if (l) l.textContent = `Decay heat ${(S.h * C.MWT).toFixed(0)} MWt. Reactor ${S.Tc.toFixed(0)} °C, level ${S.level.toFixed(0)}%, pool ${S.pT.toFixed(0)} °C.`;
      return;
    }
    resultKey = key;
    box.hidden = false;
    const again = '<p><button class="act" type="button" id="toIdle">Replay / Reset</button></p>';
    if (P === 'tripped') {
      const why = {
        'High steam pressure': 'Steam was made faster than the turbine and bypass could take it, so pressure hit the trip setting.',
        'Low reactor water level': 'Feedwater was lost and the water fell too low. Cutting power quickly would have saved this run.',
        'High reactor power': 'Power went above the protection limit.',
        'Feedwater pump trip': 'Feedwater pump trip forced turbine shutdown and the reactor SCRAM sequence.',
        'Loss of offsite power': 'The grid connection was lost. Diesels or a gas turbine must keep pumps and controls alive.',
        'Manual scram by operator': 'You tripped the reactor by hand.'
      }[S.why] || '';
      box.innerHTML = `<h2>Safety system shut the reactor down</h2><p>${why}</p><p><b>Now:</b> the isolation condenser and pool cool the core by gravity, with no pumps or power. Press <b>RESTART</b> for a new run.</p><p id="live" class="note"></p>${again}`;
    } else if (P === 'failed') {
      const why = {
        'Containment overpressure': 'Heat built up faster than the pool and RHR could remove it. Cool the pool with RHR, or open the filtered vent before pressure gets this high.',
        'Core uncovered: fuel damage': 'Water fell below the fuel with no injection. Keep RCIC or HPCF available, restore AC power, or depressurise with ADS and inject with the fire engine.'
      }[S.why] || '';
      box.innerHTML = `<h2>${S.why}</h2><p>${why}</p><p>Press <b>RESTART</b> to try again.</p>${again}`;
    } else {
      const m = B.summary(S), st = '★'.repeat(m.stars) + `<span class="off">${'★'.repeat(3 - m.stars)}</span>`;
      box.innerHTML = `<h2>Scenario Complete!</h2><div class="stars">${st}</div><ul><li>Completed BWRX-300 startup & natural circulation heat-up (${Math.round(m.heat * 100)}% within limit)</li><li>Navigated feedwater & grid transients (${S.evPass} events resolved)</li><li>Matched Ontario grid dispatch ${Math.round(m.acc * 100)}% of the shift</li><li><b>Key takeaway:</b> Natural circulation, passive isolation condensers, and timely operator action keep the BWRX-300 safe.</li></ul><p>Score: <b>${Math.round(Math.max(0, S.score))}</b></p>${again}`;
    }
  }

  /* ---- 2D Mimic Elements ---- */
  function flow(id, f) {
    const e = $(id);
    if (!e) return;
    f = clamp(f, 0, 1);
    if (f < 0.015) { e.style.opacity = '0'; return; }
    f = Math.sqrt(f);
    e.style.opacity = (0.35 + 0.65 * f).toString();
    e.style.setProperty('--dur', (1.7 - 1.3 * f).toFixed(2) + 's');
  }

  const rods = [...document.querySelectorAll('#rods line')];
  function valve(id, open) {
    const e = $(id);
    if (!e) return;
    e.style.fill = open ? 'var(--green)' : '#2a3a40';
  }

  /* ---- 3D Plant Renderer Initialization ---- */
  const p3cam = { yaw: -0.45, pitch: 0.5, zoom: 1, hover: null, hit: null, labels: true, focus: false };
  const cameraStart = performance.now();
  let introCameraDone = false;
  const p3still = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  let plantMode = '3d';

  function p3draw() {
    const cv = $('p3c');
    if (!cv) return;
    const parent = cv.parentElement || cv.parentNode;
    const W = Math.max(320, Math.round(parent ? parent.clientWidth : cv.clientWidth));
    const H = Math.max(240, Math.round(parent && parent.clientHeight > 100 ? parent.clientHeight : clamp(W * 0.54, 320, 650)));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const targetW = Math.round(W * dpr);
    const targetH = Math.round(H * dpr);
    if (cv.width !== targetW || cv.height !== targetH) {
      cv.width = targetW;
      cv.height = targetH;
    }

    const hud = {
      core: $('tCore').textContent,
      steam: $('tSteam').textContent,
      lvl: $('tLvl').textContent,
      pool: $('tPool').textContent,
      ic: $('tIC').textContent,
      mwe: S.mwe.toFixed(0) + ' MWe',
      grid: $('tDisp').textContent
    };

    if (window.BWR_3D) {
      const elapsed = (performance.now() - cameraStart) / 1000;
      if (!introCameraDone && !p3still) {
        p3cam.yaw = -0.45 - 0.35 * Math.max(0, 1 - elapsed / 4);
        if (elapsed >= 4) introCameraDone = true;
      }
      window.BWR_3D.p3Scene(cv.getContext('2d'), W, H, dpr, performance.now() / 1000, S, C, hud, p3cam, p3still);
    }
  }

  // Landing-page plant. Drawn independently of the control-room plant mode, because Basic mode
  // opens on the 2D schematic and p3draw() is skipped there, which left the intro canvas blank.
  function introDraw() {
    const introCanvas = $('introPlant');
    if (!introCanvas || !window.BWR_3D) return;
    const iw = introCanvas.clientWidth, ih = introCanvas.clientHeight;
    if (!iw || !ih) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (introCanvas.width !== Math.round(iw * dpr) || introCanvas.height !== Math.round(ih * dpr)) {
      introCanvas.width = Math.round(iw * dpr); introCanvas.height = Math.round(ih * dpr);
    }
    const elapsed = (performance.now() - cameraStart) / 1000;
    const preview = { ...S, pw: 0.65, qt: 550, pth: 565, mwe: 195, rpm: 1500, turbOn: true, Tc: 285, fwNow: 0.65, icOpen: true, qic: C.IC_MAX * 0.5 };
    window.BWR_3D.p3Scene(introCanvas.getContext('2d'), iw, ih, dpr, performance.now() / 1000, preview, C, {}, { yaw: -0.45 + (p3still ? 0 : Math.sin(elapsed * 0.1) * 0.12), pitch: 0.5, zoom: 1, intro: true, labels: false }, p3still);
    introCanvas.setAttribute('data-scene-ready', 'true');
  }

  // Bind 3D Canvas Interactivity & Click-to-Open in New Window
  (function () {
    const cv = $('p3c');
    if (!cv) return;
    let dragObj = null;

    const at = e => {
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, h = p3cam.hit || {};
      const contains = n => {
        const b = h[n];
        return b && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
      };
      // The guided target must win when its projected bounds overlap a larger system,
      // such as the vessel sitting inside containment.
      if (p3cam.guidedTarget && contains(p3cam.guidedTarget)) return p3cam.guidedTarget;
      for (const n of ['ic', 'boron', 'fw', 'cond', 'turb', 'containment', 'rpv']) {
        if (contains(n)) return n;
      }
      return null;
    };

    let hasDragged = false;
    let downX = 0, downY = 0;

    cv.addEventListener('pointerdown', e => {
      hasDragged = false;
      downX = e.clientX;
      downY = e.clientY;
      dragObj = { x: e.clientX, y: e.clientY, yaw: p3cam.yaw, pitch: p3cam.pitch };
    });

    cv.addEventListener('pointermove', e => {
      if (dragObj) {
        const dx = e.clientX - downX, dy = e.clientY - downY;
        if (Math.abs(dx) + Math.abs(dy) > 5) hasDragged = true;
        if (hasDragged) {
          p3cam.yaw = dragObj.yaw + dx * 0.008;
          if (e.pointerType === 'mouse') p3cam.pitch = clamp(dragObj.pitch + dy * 0.006, 0.15, 1.2);
          cv.style.cursor = 'grabbing';
          hideSubTooltip();
        }
      } else {
        p3cam.hover = at(e);
        cv.style.cursor = p3cam.hover ? 'pointer' : 'grab';
        if (p3cam.hover) showSubTooltip(p3cam.hover, e.clientX, e.clientY);
        else hideSubTooltip();
      }
    });

    cv.addEventListener('pointerup', () => {
      dragObj = null;
      cv.style.cursor = p3cam.hover ? 'pointer' : 'grab';
    });

    // Click selects subsystem in contextual inspector side panel
    cv.addEventListener('click', e => {
      if (hasDragged) return;
      const clickedPart = at(e);
      if (clickedPart) {
        selectSubsystem(clickedPart);
      }
    });

    cv.addEventListener('pointercancel', () => { dragObj = null; hideSubTooltip(); });
    cv.addEventListener('pointerleave', () => { if (!dragObj) p3cam.hover = null; hideSubTooltip(); });

    cv.addEventListener('keydown', e => {
      const m = {
        ArrowLeft: () => { p3cam.yaw -= 0.15; },
        ArrowRight: () => { p3cam.yaw += 0.15; },
        ArrowUp: () => { p3cam.pitch = clamp(p3cam.pitch + 0.08, 0.15, 1.2); },
        ArrowDown: () => { p3cam.pitch = clamp(p3cam.pitch - 0.08, 0.15, 1.2); }
      }[e.key];
      if (m) { m(); e.preventDefault(); }
    });

    $('p3L').addEventListener('click', () => { p3cam.yaw -= 0.3; });
    $('p3R').addEventListener('click', () => { p3cam.yaw += 0.3; });
    // Wheel zoom on 3D canvas
    cv.addEventListener('wheel', e => {
      e.preventDefault();
      p3cam.zoom = clamp((p3cam.zoom || 1) * (e.deltaY < 0 ? 1.08 : 0.92), 0.5, 3.0);
    }, { passive: false });

    $('p3Reset').addEventListener('click', () => {
      p3cam.yaw = -0.45;
      p3cam.pitch = 0.5;
      p3cam.zoom = 1;
    });

    const zIn = $('p3ZoomIn');
    if (zIn) zIn.addEventListener('click', () => { p3cam.zoom = clamp((p3cam.zoom || 1) * 1.18, 0.5, 3.0); });
    const zOut = $('p3ZoomOut');
    if (zOut) zOut.addEventListener('click', () => { p3cam.zoom = clamp((p3cam.zoom || 1) / 1.18, 0.5, 3.0); });

    $('p3Lab').addEventListener('click', () => {
      p3cam.labels = !p3cam.labels;
      press($('p3Lab'), p3cam.labels);
    });

    $('p3Focus').addEventListener('click', () => {
      p3cam.focus = !p3cam.focus;
      press($('p3Focus'), p3cam.focus);
      // Show the destination state (what you'll switch TO)
      $('p3Focus').textContent = p3cam.focus ? '🏭 Whole plant' : '⚛ Reactor focus';
    });

    // Top toolbar component buttons always open the synchronized detail model.
    // Clicking components inside the 2D schematic opens the in-page inspector instead.
    $('p3Rpv').addEventListener('click', () => openDetailWindow('rpv'));
    $('p3IC').addEventListener('click', () => openDetailWindow('ic'));
    $('p3Turb').addEventListener('click', () => openDetailWindow('turb'));
    $('p3Cond').addEventListener('click', () => openDetailWindow('cond'));

    // Switch between the 2D schematic and the 3D plant.
    // Basic owns the manual toggle; Advanced stays in the 3D view.
    function setPlantMode(m) {
      if (simMode !== 'guided' && simMode !== 'free-basic') m = '3d';
      plantMode = m;
      document.querySelector('.canvas-wrap')?.setAttribute('data-plant-mode', plantMode);
      if (plantMode === '2d') {
        $('p3c').setAttribute('hidden', '');
        $('mimic').removeAttribute('hidden');
        $('pMode').textContent = '3D view';
      } else {
        $('mimic').setAttribute('hidden', '');
        $('p3c').removeAttribute('hidden');
        $('p3only').removeAttribute('hidden');
        $('pMode').textContent = '2D diagram';
      }
    }
    $('pMode').addEventListener('click', () => {
      if (simMode !== 'guided' && simMode !== 'free-basic') return;
      setPlantMode(plantMode === '3d' ? '2d' : '3d');
    });
    const btnMalfunctions = $('btnMalfunctions');
    const openGuidedMalfunctionPanel = () => {
      if (guidedMalfunctionPanel) return;
      const host = $('pbar');
      if (!host) return;
      const panel = document.createElement('div');
      panel.style.position = 'absolute';
      panel.style.right = '0.5rem';
      panel.style.top = '2.5rem';
      panel.style.zIndex = '30';
      panel.style.background = '#fff';
      panel.style.border = '1px solid #d5d9de';
      panel.style.borderRadius = '8px';
      panel.style.boxShadow = '0 10px 24px rgba(0,0,0,0.2)';
      panel.style.padding = '0.55rem';
      panel.style.display = 'grid';
      panel.style.gap = '0.45rem';
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', 'Guided malfunctions');
      const injectBtn = el('button', 'sw alert', 'Trip feedwater pump');
      injectBtn.type = 'button';
      injectBtn.addEventListener('click', () => {
        B.inject(S, 'fw');
        closeGuidedMalfunctionPanel();
      });
      const closeBtn = el('button', 'act', 'Close');
      closeBtn.type = 'button';
      closeBtn.addEventListener('click', closeGuidedMalfunctionPanel);
      panel.appendChild(injectBtn);
      panel.appendChild(closeBtn);
      host.appendChild(panel);
      guidedMalfunctionPanel = panel;
    };
    if (btnMalfunctions) {
      btnMalfunctions.addEventListener('click', () => {
        const group = $('grp_malfunctions');
        if (group) {
          group.classList.remove('collapsed');
          const header = group.querySelector('.grp-header');
          if (header) header.setAttribute('aria-expanded', 'true');
          group.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        if (isGuided()) {
          if (guidedMalfunctionPanel) closeGuidedMalfunctionPanel();
          else openGuidedMalfunctionPanel();
          return;
        }
        closeGuidedMalfunctionPanel();
        selectSubsystem('fw');
      });
    }
    window.__setPlantMode = setPlantMode;
    window.__setTourView = () => {
      p3cam.labels = true;
      p3cam.focus = false;
      setPlantMode('3d');
      document.querySelectorAll('.sub-tooltip').forEach(el => { el.hidden = true; });
    };
    window.__setTourFocus = part => {
      p3cam.labels = true;
      p3cam.focus = part !== 'whole';
      setPlantMode('3d');
      if (part === 'rpv') p3cam.yaw = -0.45;
      if (part === 'ic') p3cam.yaw = -0.9;
      if (part === 'turb') p3cam.yaw = 0.25;
      if (part === 'cond') p3cam.yaw = 0.9;
    };
    // Basic modes use 3D for the plant overview. Subpart toolbar buttons open 2D.
    setPlantMode('3d');

    // Launch Mode Buttons (2nd Screen vs Full New Tab)
    const btn2nd = $('btn2ndScreen');
    const btnTab = $('btnNewTab');

    if (btn2nd && btnTab) {
      btn2nd.addEventListener('click', async () => {
        launchMode = '2ndScreen';
        press(btn2nd, true);
        press(btnTab, false);
        const hasMulti = await requestScreenPermission();
        if (!hasMulti && !('getScreenDetails' in window)) {
          console.log('Window management API not available or single screen');
        }
      });

      btnTab.addEventListener('click', () => {
        launchMode = 'newTab';
        press(btn2nd, false);
        press(btnTab, true);
      });
    }

    // 2D SVG clickable & hoverable subsystems -> Contextual Side Panel & Hover Tooltip
    document.querySelectorAll('#mimic .schem-sub').forEach(el => {
      const subId = el.dataset.sub;
      if (!subId) return;
      el.addEventListener('click', ev => {
        ev.stopPropagation();
        selectSubsystem(subId);
      });
      el.addEventListener('keydown', ev => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          selectSubsystem(subId);
          ev.preventDefault();
        }
      });
      el.addEventListener('pointermove', ev => showSubTooltip(subId, ev.clientX, ev.clientY));
      el.addEventListener('pointerleave', hideSubTooltip);
    });
  })();

  /* ---- Master Render Function ---- */
  let previousGuidedRecoveryStep = 0;
  const guideNow = () => performance.now();
  function setGuideToast(msg) { guideToast = msg; guideToastUntil = guideNow() + 5000; }
  function setGuideWarn(msg) { guideWarn = msg; guideWarnUntil = guideNow() + 5000; }
  // Validation: the recovery steps only accept the correct action. Returns true when a click was refused.
  function blockedByGuide(key) {
    if (hasRecoveryFlow() && S.scram && guidedRecoveryExpected === 1 && key === 'slc') {
      setGuideWarn(isGuided() ? 'Not yet. First move the control rod lever to 100% insertion.' : 'Not yet. Step 1 first: insert the control rods (the flashing reactor vessel).');
      return true;
    }
    return false;
  }

  function updateGuidedRecoveryCue() {
    const flow = hasRecoveryFlow();
    // Basic Free Play also reaches the recovery flow when the operator trips the plant by hand.
    if (flow && S.scram && S.phase !== 'failed' && guidedRecoveryExpected === 0) guidedRecoveryExpected = 1;
    if (!S.scram && guidedRecoveryExpected > 0) guidedRecoveryExpected = 0;
    if (flow && S.scram && guidedRecoveryExpected === 1 && (!isGuided() || S.guidedRodConfirmed) && S.ctl.rodCmd >= 100 && S.rod <= 0.04) {
      S.guidedRodConfirmed = true;
      guidedRecoveryExpected = 2;
    }
    if (flow && S.scram && guidedRecoveryExpected === 2 && S.guidedRodConfirmed && S.ctl.slc && S.boron >= 0.9) guidedRecoveryExpected = 3;
    const target = flow && S.scram ? ({ 1: isGuided() ? null : 'rpv', 2: 'boron' }[guidedRecoveryExpected] || null) : null;
    p3cam.guidedTarget = target;
    document.querySelectorAll('#mimic .schem-sub').forEach(node => node.classList.toggle('guided-target', node.dataset.sub === target));
    if (previousGuidedRecoveryStep !== guidedRecoveryExpected) {
      const was = previousGuidedRecoveryStep;
      previousGuidedRecoveryStep = guidedRecoveryExpected;
      if (was === 1 && guidedRecoveryExpected === 2) setGuideToast('✓ Control rods inserted. The chain reaction has stopped.');
      if (was === 2 && guidedRecoveryExpected === 3) setGuideToast('✓ Boron injected. Recovery complete.');
      // Advanced (3D): ease the view in on the reactor building so the flashing part is easy to find.
      if ((guidedRecoveryExpected === 1 || guidedRecoveryExpected === 2) && plantMode === '3d' && !p3cam.focus) {
        p3cam.focus = true; press($('p3Focus'), true); $('p3Focus').textContent = '🏭 Whole plant';
      }
      if (selectedSub) renderInspector(true);
    }
  }

  /* ---- Instruction card: "do this, then do this" with the target flashing ---- */
  function guideInfo() {
    const P = S.phase;
if (hasRecoveryFlow() && S.scram && P !== 'failed') {
      const e = guidedRecoveryExpected;
      const isFwTrip = !S.fwOK || (S.why && S.why.toLowerCase().includes('feedwater'));
if (e === 1) return {
        step: 'SCRAM · STEP 1 OF 2',
        title: isFwTrip ? 'FEEDWATER TRIP → SCRAM IN PROGRESS' : 'SCRAM IN PROGRESS',
        compactText: isFwTrip,
        short: isFwTrip
          ? 'Feedwater pumps tripped and water level dropped below 75% into the red trip zone (62%), triggering an automatic SCRAM. Move the control rod lever straight to 100% insertion.'
          : 'Move the control rod lever straight to 100% insertion.',
        where: 'Control rod lever',
        set: '100% insertion',
        then: 'Control rods insert fully into the core to stop fission while passive cooling removes decay heat.'
      };
      if (e === 2) return {
        step: 'SCRAM · STEP 2 OF 2',
        title: 'Start boron injection',
        compactText: isFwTrip,
        short: S.ctl.slc
          ? `Boron is ON at ${(S.boron * 100).toFixed(0)}%. Keep injection active.`
          : 'Start boron injection as the independent backup shutdown action following the feedwater trip SCRAM.',
        where: 'Boron injection system',
        set: 'ON',
        then: 'Boron provides a second shutdown layer while the reactor cools safely.'
      };
      if (e === 3) return {
        step: 'REACTOR SAFE',
        title: 'Reactor off and safe',
        short: 'Feedwater trip SCRAM recovery is complete. Passive isolation condensers are removing decay heat.',
        where: 'Control rods and boron',
        set: '100% inserted / boron ON',
        then: 'The reactor remains shut down until restart is requested.'
      };
    }
    if (!isGuided() || S.scram || P === 'failed' || P === 'tripped') return null;
    if (P === 'complete') return {
      step: 'PLANT ONLINE',
      title: 'Plant on and functional',
      do: 'Startup is complete. The reactor is synchronized and supplying 300 MWe.',
      where: 'Electrical output and grid dispatch',
      set: '300 MWe / 20% control rod insertion',
      then: 'Real startup would take about 24 hours. The plant is now stable and available.'
    };
    if (P === 'idle') return { step: 'STARTUP · STEP 1 OF 5', title: 'Start the plant (Feedwater pump trip)', where: 'START PLANT (operator desk, flashing)', set: 'Control rods: 100% inserted', then: 'The reactor starts cold and at 0% power.', do: 'Press the flashing START PLANT button.' };
    if (P === 'heatup') {
      // In guided mode step 2, the operator lowers rods through 80 → 50 → 20 with a
      // 10-second hold at each threshold.  The heat-up rate warning is suppressed here
      // so the guide card always shows the next concrete action.
      const holdingAt80 = S.ctl.rodCmd <= 80 && S.ctl.rodCmd > 50 && !guidedWait80Done;
      const holdingAt50 = S.ctl.rodCmd <= 50 && S.ctl.rodCmd > 20 && !guidedWait50Done;
      if (S.ctl.rodCmd > 80) return { step: 'STARTUP · STEP 2 OF 5', title: 'Remove control rods', do: 'Lower control rod insertion to start the reactor.', where: 'Control-rod insertion lever', set: '80% insertion', then: 'The core starts producing heat and warm-up begins.' };
      if (holdingAt80) {
        const left = guidedWait80Start ? Math.max(0, Math.ceil((10000 - (performance.now() - guidedWait80Start)) / 1000)) : 10;
        return { step: 'STARTUP · STEP 2 OF 5', title: 'Observe heat-up at 80%', do: `Core is heating at 80% insertion. Wait ${left} seconds for the core to stabilise before lowering further.`, where: 'Control-rod insertion lever (hold at 80%)', set: 'Hold at 80%', then: 'Once the core stabilises, lower insertion to 50%.' };
      }
      if (S.ctl.rodCmd > 50) return { step: 'STARTUP · STEP 2 OF 5', title: 'Reduce insertion to 50%', do: 'Lower control rod insertion to continue the startup.', where: 'Control-rod insertion lever', set: '50% insertion', then: 'Core heat and steam production continue rising.' };
      if (holdingAt50) {
        const left = guidedWait50Start ? Math.max(0, Math.ceil((10000 - (performance.now() - guidedWait50Start)) / 1000)) : 10;
        return { step: 'STARTUP · STEP 2 OF 5', title: 'Observe heat-up at 50%', do: `Core is heating at 50% insertion. Wait ${left} seconds for steam pressure to build before lowering further.`, where: 'Control-rod insertion lever (hold at 50%)', set: 'Hold at 50%', then: 'Once pressure builds, lower insertion to 20%.' };
      }
      if (S.ctl.rodCmd > 20) return { step: 'STARTUP · STEP 2 OF 5', title: 'Lower to 20%', do: 'Lower control rod insertion to the minimum operating position.', where: 'Control-rod insertion lever', set: '20% insertion', then: 'The reactor reaches its full-power operating floor.' };
      return { step: 'STARTUP · STEP 3 OF 5', title: 'Heat and synchronize', do: 'Wait for 6.8 MPa, or press Steam Ready to skip warm-up.', where: 'Steam Ready button (top banner)', set: 'Turbine grid synchronization', then: 'At 6.8 MPa the turbine syncs to the grid.' };
    }
    if (P === 'power') return { step: 'STARTUP · STEP 4 OF 5', title: 'Raise to full power', do: 'At 20% insertion, hold the operating floor and synchronize the turbine.', where: 'Control rod insertion or Fast to 100% Power', set: '20% insertion', then: 'The plant delivers 300 MWe to the grid.' };
    if (P === 'grid') {
      if (!S.fwOK) return {
        step: 'FEEDWATER TRIP',
        title: 'Feedwater pump is tripping',
        compactText: true,
        do: `Feedwater pump tripped — water supply lost. Reactor water level is dropping (${S.level.toFixed(0)}%) past 75% toward the 62% red SCRAM setpoint.`,
        where: 'Water level dial',
        set: 'Observe level dropping below 75% to 62%',
        then: 'Automatic SCRAM begins once water level reaches the red zone (62%).'
      };
      if (S.ev.tu === 1) return { step: 'GRID EVENT', title: 'Grid emergency', do: 'Increase control rod insertion before the turbine trips.', where: 'Control rod insertion lever', set: 'Above 20%', then: 'The turbine stays connected to the grid.' };
      if (S.ev.tu === 2) return { step: 'GRID EVENT', title: 'Turbine offline', do: 'Keep rod insertion above the 20% operating floor while steam bypasses to the condenser.', where: 'Control rod insertion lever', set: 'Keep insertion elevated', then: 'The turbine returns to the grid.' };
      return {
        step: 'PLANT ONLINE',
        title: 'Plant on and functional',
        do: 'Plant online at 300 MWe. Real startup takes about 24 hours.',
        where: 'Electrical output dial',
        set: '20% insertion floor',
        then: S.ev.fw === 2 ? 'Feedwater event complete. Continue normal grid-following operation.' : 'The feedwater pump trip scenario follows.'
      };
    }
    return null;
  }

  function updateGuidedControlHighlights() {
    const needsFeedwaterRecovery = false;
    const feedwaterGroupHeader = document.querySelector('#grp_feedwater_and_level .grp-header');
    const standbyPumpRow = document.querySelector('[data-control="rfpStby"]');
    const standbyPumpButton = standbyPumpRow?.querySelector('button');
    feedwaterGroupHeader?.classList.toggle('guided-required', needsFeedwaterRecovery);
    standbyPumpRow?.classList.toggle('guided-required', needsFeedwaterRecovery);
    standbyPumpButton?.classList.toggle('guided-required', needsFeedwaterRecovery);
  }

  let guideEl = null, guideKey = '';
  let selectedGuideStep = -1;
  function updateGuideCard() {
    const missionHero = document.querySelector('.mission-hero');
    if (!missionHero) return;
    if (!guideEl) {
      guideEl = document.createElement('div');
      guideEl.className = 'guide-card';
      guideEl.setAttribute('role', 'status');
      guideEl.setAttribute('aria-live', 'polite');
      guideEl.hidden = true;
      guideEl.innerHTML = '<div class="guide-body"></div>';
      missionHero.insertBefore(guideEl, missionHero.querySelector('.mission-mode-toggle'));
      guideEl.addEventListener('click', event => {
        const button = event.target instanceof Element
          ? event.target.closest('[data-guide-step]')
          : null;
        if (!button) return;
        const stage = Number(button.getAttribute('data-guide-step'));
        if (!Number.isInteger(stage) || stage < 0 || stage > 4) return;
        event.preventDefault();
        event.stopPropagation();
        selectedGuideStep = stage;
        window.__bwr?.jumpToStage(stage);
        guideKey = '';
        render();
      });
    }
    const P = S.phase;
    const inferredStep = P === 'idle' ? 0
      : P === 'heatup' ? (S.ctl.rodCmd > 20 ? 1 : 2)
      : P === 'power' ? 3
      : P === 'grid' ? 4
      : -1;
    if (selectedGuideStep >= 0 && inferredStep !== selectedGuideStep) selectedGuideStep = -1;
    let info = guideInfo();
    if (!S.scram && selectedGuideStep >= 0 && !(P === 'grid' && (!S.fwOK || S.ev.tu > 0)) && !(P === 'heatup' && S.rate > C.HEAT_LIM && S.Tc < 275)) {
      const selectedStartupInfo = [
        {
          step: 'STARTUP · STEP 1 OF 5',
          title: 'Start the plant (Feedwater pump trip)',
          do: 'Press the flashing START PLANT button.',
          where: 'START PLANT (operator desk, flashing)',
          set: 'Click once',
          then: 'The reactor starts and begins to heat up.'
        },
        {
          step: 'STARTUP · STEP 2 OF 5',
          title: 'Reduce control rod insertion',
          do: 'Lower insertion through 80%, 50%, and 20%.',
          where: 'Control-rod insertion lever (right of the dials)',
          set: '80%, 50%, then 20% insertion',
          then: 'Natural circulation starts and the core begins to warm.'
        },
        {
          step: 'STARTUP · STEP 3 OF 5',
          title: 'Warm up to operating pressure',
          do: 'Wait for the core to warm, or press the flashing Steam Ready button.',
          where: 'Steam Ready button (top banner)',
          set: 'Click once',
          then: 'At 6.8 MPa the turbine syncs to the grid.'
        },
        {
          step: 'STARTUP · STEP 4 OF 5',
          title: 'Raise to full power',
          do: 'Hold the 20% insertion operating floor to raise turbine output.',
          where: 'Control-rod insertion lever or Fast to 100% Power',
          set: '20% insertion',
          then: 'The plant delivers 300 MWe to the grid.'
        },
        {
          step: 'PLANT ONLINE',
          title: 'Plant on and functional',
          do: 'Plant online at 300 MWe. Real startup takes about 24 hours.',
          where: 'Electrical output dial',
          set: '20% insertion floor',
          then: S.ev.fw === 2 ? 'Feedwater event complete. Continue normal grid-following operation.' : 'The feedwater pump trip scenario follows.'
        }
      ][selectedGuideStep];
      if (selectedStartupInfo) info = selectedStartupInfo;
    }
    guideEl.hidden = !info;
    missionHero.toggleAttribute('data-guide-active', !!info);
const status = S.scram && (guidedRecoveryExpected === 1 || guidedRecoveryExpected === 2) ? 'scram'
      : (P === 'grid' && !S.fwOK && !S.scram) ? 'scram'
      : S.scram && guidedRecoveryExpected === 3 ? 'safe'
      : isGuided() && P === 'grid' && S.fwOK ? 'online' : '';
    if (status) missionHero.setAttribute('data-guide-status', status);
    else missionHero.removeAttribute('data-guide-status');
    guideEl.setAttribute('role', status === 'scram' ? 'alert' : 'status');
    if (!info) { guideKey = ''; return; }
    const text = info.do || info.short;
    const key = [
      info.step, info.title, info.where, info.set, info.then,
      S.phase, selectedGuideStep, !!info.compactText
    ].join('|');
    if (key !== guideKey) {
      guideKey = key;
      guideEl.classList.remove('compact');
      const meta = `<ul class="guide-meta"><li><b>Where</b><span>${info.where}</span></li><li><b>Set</b><span>${info.set}</span></li><li><b>Then</b><span>${info.then}</span></li></ul>`;
      const steps = ['Start plant', 'Lower insertion', 'Warm reactor', 'Raise power', 'Follow grid'];
      const active = selectedGuideStep >= 0 ? selectedGuideStep : inferredStep;
      const nav = !S.scram ? `<div class="guide-steps" role="group" aria-label="Startup steps">${steps.map((name, index) => `<button type="button" class="guide-step-button${index === active ? ' active' : ''}" data-guide-step="${index}" aria-current="${index === active ? 'step' : 'false'}">${index + 1}. ${name}</button>`).join('')}</div>` : '';
      guideEl.querySelector('.guide-body').innerHTML = `<div class="guide-head"><span class="guide-step">${info.step}</span><b>${info.title}</b></div><p class="guide-do">${text}</p>${meta}${nav}`;
    }
    const liveInstruction = guideEl.querySelector('.guide-do');
    if (liveInstruction) {
      liveInstruction.textContent = text;
      liveInstruction.style.fontSize = info.compactText ? '0.84rem' : '';
      liveInstruction.style.lineHeight = info.compactText ? '1.3' : '';
    }
    const now = guideNow();
    const showToast = !!guideToast && now < guideToastUntil, showWarn = !!guideWarn && now < guideWarnUntil;
    let toastHost = document.querySelector('.guide-notification');
    if (!toastHost) {
      toastHost = document.createElement('div');
      toastHost.className = 'guide-notification';
      toastHost.setAttribute('role', 'status');
      toastHost.setAttribute('aria-live', 'polite');
      document.querySelector('.museum')?.appendChild(toastHost);
    }
    const message = showToast ? guideToast : showWarn ? guideWarn : '';
    toastHost.className = 'guide-notification' + (showWarn ? ' warning' : showToast ? ' success' : '');
    toastHost.textContent = message;
    toastHost.hidden = !message;
    // The recovery control flashes only once it can actually be used.
    const recBtn = $('btnScramRecover');
    if (recBtn) recBtn.classList.toggle('guided-required', simMode === 'free-basic' && guidedRecoveryExpected === 3 && !recBtn.disabled);
  }

  function render() {
    if (simMode === 'free-advanced') {
      const warningSub = !S.fwOK ? 'fw' : S.turbTrip > 0 ? 'turb' : (!S.offsite || !S.sea) ? 'cond' : S.atws ? 'rpv' : null;
      // Only flash the affected part. Do not open its inspector or select it for the operator.
      if (warningSub !== freeWarningSub) freeWarningSub = warningSub;
      p3cam.warnTarget = warningSub;
      if (warningSub) p3cam.guidedPulse = 2.2 + (Math.sin(performance.now() / 170) + 1) * 0.9;
      document.querySelectorAll('#mimic .schem-sub').forEach(node => node.classList.toggle('warn-target', node.dataset.sub === warningSub));
    } else if (freeWarningSub || p3cam.warnTarget) {
      freeWarningSub = null;
      p3cam.warnTarget = null;
      document.querySelectorAll('#mimic .schem-sub.warn-target').forEach(node => node.classList.remove('warn-target'));
    }
    updateGuidedRecoveryCue();
    // --- Guided step 2 wait logic: track 10-second pauses at 80% and 50% insertion ---
    if (isGuided() && S.phase === 'heatup') {
      const now = performance.now();
      // 80% threshold
      if (S.ctl.rodCmd <= 80 && S.ctl.rodCmd > 50) {
        if (!guidedWait80Start) guidedWait80Start = now;
        if (!guidedWait80Done && (now - guidedWait80Start >= 10000)) guidedWait80Done = true;
      } else if (S.ctl.rodCmd > 80) {
        guidedWait80Start = 0; guidedWait80Done = false;
      }
      // 50% threshold
      if (S.ctl.rodCmd <= 50 && S.ctl.rodCmd > 20) {
        if (!guidedWait50Start) guidedWait50Start = now;
        if (!guidedWait50Done && (now - guidedWait50Start >= 10000)) guidedWait50Done = true;
      } else if (S.ctl.rodCmd > 50) {
        guidedWait50Start = 0; guidedWait50Done = false;
        guidedPressure685Start = 0; guidedFeedwaterTripped = false;
      }
    } else {
      // Reset when not in guided heatup
      guidedWait80Start = 0; guidedWait80Done = false;
      guidedWait50Start = 0; guidedWait50Done = false;
      guidedPressure685Start = 0; guidedFeedwaterTripped = false;
    }

if (S.phase !== 'grid') {
      guidedPressure685Start = 0;
      guidedFeedwaterTripped = false;
    }

    updateGuideCard();
    updateGuidedControlHighlights();
    const hot = S.phase !== 'idle', c = S.ctl;
    const per = Math.abs(S.dln) > 0.004 ? 1 / S.dln : Infinity;

    // Water level in 2D SVG
    $('wtr').setAttribute('y', clamp(170 + (100 - S.level) * 1.6, 150, 366));
    $('wtr').setAttribute('height', Math.max(2, 368 - clamp(170 + (100 - S.level) * 1.6, 150, 366)));
    if (window.BWR_3D) {
      $('core').style.fill = window.BWR_3D.coreColor(Math.sqrt(S.pw) * 0.9 + S.h * 2);
    }
    rods.forEach(l => l.setAttribute('y2', 356 - S.rod * 54));

    const nat = S.Tc > 100 ? S.pth / 300 : 0;
    flow('riser', nat); flow('dcL', nat); flow('dcR', nat);
    flow('fSteam', (S.qt + S.qb + S.qic) / C.MWT * 1.4);
    flow('fExh', S.qt / C.MWT * 1.4);
    flow('fByp', S.qb / C.QB_MAX);
    flow('fIcIn', S.qic / C.IC_MAX);
    flow('fIcOut', S.qic / C.IC_MAX);
    flow('fFw', S.fwNow);
    const bInj = c.slc && S.tank > 0 && S.ac;
    flow('fBoron', bInj ? 1 : 0);
    flow('fSrv', S.qsrv > 5 ? clamp(S.qsrv / 400, 0.2, 1) : 0);
    const cwFlowNorm = (S.offsite && S.sea) ? c.cw / 3 : 0;
    flow('fCwIn', cwFlowNorm);
    flow('fCwOut', cwFlowNorm);

    valve('vIC', S.icOpen);
    valve('vBy', S.qb > 5);
    if ($('vGov')) valve('vGov', S.turbOn && S.turbTrip <= 0 && S.qt > 5);
    if ($('vPrim')) valve('vPrim', S.ctl.msiv);
    if ($('vSlc')) valve('vSlc', bInj);
    if ($('vSrv')) valve('vSrv', S.srv || S.adsOn);
    if ($('vFwChk')) valve('vFwChk', S.fwNow > 0.02);
    if ($('vVent')) valve('vVent', S.ctl.vent);
    if ($('slcPump')) $('slcPump').style.fill = bInj ? '#7c3aed' : '#1e293b';
    if ($('cwPump')) $('cwPump').style.fill = cwFlowNorm > 0 ? '#1c4a37' : '#6a1b14';
    if ($('boronTankFill')) {
      const h = Math.max(1, 48 * clamp(S.tank / 100, 0, 1));
      $('boronTankFill').setAttribute('height', h);
      $('boronTankFill').setAttribute('y', 310 - h);
    }
    $('pump').style.fill = S.fwNow > 0.02 ? '#1c4a37' : '#6a1b14';
    $('pump').style.stroke = S.fwNow > 0.02 ? '#5b7983' : 'var(--red)';
    $('turb').style.fill = S.turbOn && S.turbTrip <= 0 ? '#1c4a37' : S.turbTrip > 0 ? '#5a3d0d' : '#16262d';

    const f = clamp((S.pT - 30) / 90, 0, 1);
    $('spool').style.fill = `rgb(${Math.round(43 + 212 * f)},${Math.round(121 + 17 * f)},${Math.round(184 - 123 * f)})`;
    $('tMWe').textContent = S.mwe.toFixed(0) + ' MWe';
    $('tDisp').textContent = S.phase === 'grid' || S.phase === 'power' ? 'ASKS ' + S.disp : '';
    $('tSteam').textContent = `${S.p.toFixed(2)} MPa  ${S.Tc.toFixed(0)} °C (${(S.Tc + 273.15).toFixed(0)} K)`;
    $('tCore').textContent = `CORE ${(S.pw * 100).toFixed(S.pw < 0.1 ? 2 : 1)}% · ${S.pth.toFixed(0)} MWt`;
    $('tLvl').textContent = `LEVEL ${(14.2 * (S.level / 100)).toFixed(1)}m · ${S.level.toFixed(0)}%${S.fwNow > 0.02 ? '' : ' · FEED OFF'}`;
    $('tIC').textContent = [
      S.icOpen ? `ISOLATION CONDENSER OPEN  ${S.qic.toFixed(0)} MW to pool` : '',
      S.qsrv > 5 ? `RELIEF VALVES OPEN  ${S.qsrv.toFixed(0)} MW to pool` : '',
      c.vent ? 'FILTERED VENT OPEN' : ''
    ].filter(Boolean).join('   ');
    $('tPool').textContent = `POOL ${S.pT.toFixed(0)}°C · CONT ${S.pc.toFixed(0)}kPa · AC ${S.ac ? 'OK' : 'LOST'} · DC ${S.batt.toFixed(0)}%`;

    // Dials
    // Dial readouts. The sub-labels are kept short so they always fit inside the readout box.
    const pct = S.pw * 100;
    const onGrid = S.phase === 'grid' || S.phase === 'power';
    dP.set(pct, pct < 10 ? pct.toFixed(1) : pct.toFixed(0), S.pth.toFixed(0) + ' MWt');
    dE.set(S.mwe, S.mwe.toFixed(0), onGrid ? 'target ' + S.disp : '', onGrid ? S.disp : null);
    dPr.set(S.p, S.p.toFixed(2), `${S.Tc.toFixed(0)} °C`);
    dL.set(S.level, S.level.toFixed(0), S.fwNow > 0.02 ? 'feed on' : 'no feed');

    // Bars
    const hr = clamp(S.rate, 0, 250);
    $('bHeat').style.width = hr / 2.5 + '%';
    $('bHeat').style.background = hr > C.HEAT_LIM ? 'var(--red)' : 'var(--green)';
    $('vHeat').textContent = Math.round(hr) + '/min';
    const insertionPct = clamp(100 - S.rod * 80, 20, 100);
    $('bRod').style.width = insertionPct + '%';
    $('rodact').style.height = `calc((100% - 12px) * ${insertionPct / 100})`;
    $('vRod').textContent = Math.round(insertionPct) + '%';
    const bPer = $('bPer');
    const vPer = $('vPer');
    if (bPer) bPer.style.width = isFinite(per) ? clamp(100 - Math.abs(per) * 2, 4, 100) + '%' : '0';
    if (vPer) vPer.textContent = isFinite(per) ? (per > 0 ? '+' : '-') + Math.min(999, Math.abs(per)).toFixed(0) + 's' : '∞';

    // Reactivity / Criticality (per Design Notes Page 5)
    const vCrit = $('vCrit'), bCrit = $('bCrit');
    if (vCrit) {
      const rho_mK = Math.abs(S.dln) < 0.0005 ? 0 : S.dln * 12;
      let critStatus = 'steady';
      let critCol = 'var(--green)';
      if (S.scram || S.phase === 'idle' || S.pw < 0.001) {
        critStatus = 'subcritical';
        critCol = '#3f9be0';
      } else if (S.dln > 0.005) {
        critStatus = `+${rho_mK.toFixed(1)} mK (supercrit)`;
        critCol = 'var(--warn)';
      } else if (S.dln < -0.005) {
        critStatus = `${rho_mK.toFixed(1)} mK (subcrit)`;
        critCol = '#3f9be0';
      } else {
        critStatus = `${rho_mK.toFixed(1)} mK (steady)`;
        critCol = 'var(--green)';
      }
      vCrit.textContent = critStatus;
      if (bCrit) {
        bCrit.style.background = critCol;
        bCrit.style.width = clamp(50 + rho_mK * 5, 5, 100) + '%';
      }
    }

    // Annunciator Tiles - STEADY COLOR, NO FLASHING (USER REQUEST)
    TILES.forEach((t, i) => {
      const on = hot && t[2](S);
      tileEls[i].className = 'tile' + (on ? ' ' + t[1] : '');
    });

    // Stage chips
    const idx = { heatup: 0, power: 1, free: 1, grid: 2, complete: 3 }[S.phase];
    if (idx != null) maxStage = Math.max(maxStage, idx);
    chips.forEach((ch, i) => {
      ch.className = 'chip' + (i === maxStage && S.phase !== 'tripped' && S.phase !== 'complete' && S.phase !== 'failed'
        ? ' on' : i < maxStage || (S.phase === 'complete') ? ' done' : '');
    });
    if (S.phase === 'tripped' || S.phase === 'failed') {
      chips.forEach(ch => { if (ch.className === 'chip on') ch.className = 'chip'; });
    }

    $('score').textContent = S.free ? 'free' : Math.round(Math.max(0, S.score));

    // Event log
    if (S.logN !== lastLogN) {
      lastLogN = S.logN;
      $('log').innerHTML = S.log.slice(-16).reverse().map(l =>
        `<div class="log-entry ${trims[l.kind]}"><time>${mmss(l.t)}</time><span>${l.msg}</span></div>`
      ).join('') || '<div class="log-entry"><time>--:--</time><span>Waiting for plant start.</span></div>';
    }

    // Update collapsible group status badges
    updateGroupBadges();

    // Intro modal visibility
    updateIntroModal();
    coach();
    result();
    renderInspector(false);
    ups.forEach(u => u());
    miniUp.forEach(u => u());

    introDraw();

    // Draw 3D view if visible
    if (plantMode === '3d') {
      if (p3cam.guidedTarget) p3cam.guidedPulse = 2.2 + (Math.sin(performance.now() / 170) + 1) * 0.9;
      p3draw();
      document.querySelector(".canvas-wrap")?.setAttribute("data-scene-ready", "true");
    }

    // Start / Restart button state (NO PULSING ANIMATION)
    const b = $('start'), P = S.phase;
    if (P === 'idle') {
      b.className = '';
      b.innerHTML = 'START<br>PLANT';
    } else if (P === 'tripped' || P === 'complete' || P === 'failed') {
      b.className = 'again';
      b.innerHTML = 'RE<wbr>START';
    } else if (performance.now() < confirmT) {
      b.className = 'confirm';
      b.innerHTML = 'SURE?<br>CLICK';
    } else {
      b.className = 'run';
      b.innerHTML = 'RE<wbr>START';
    }
    b.disabled = P !== 'failed' && isGuided() && guidedRecoveryExpected > 0 && guidedRecoveryExpected < 3;
    b.classList.toggle('guided-required', isGuided() && (P === 'idle' || (guidedRecoveryExpected === 3 && S.scram)));

    // Hide malfunctions while "Watch startup" is active (intro + autoplay).
    const malBtn = $('btnMalfunctions');
    if (malBtn) {
      const watchStartupActive = !!document.querySelector('.museum[data-demo]');
      malBtn.hidden = watchStartupActive;
      malBtn.disabled = watchStartupActive;
      if (watchStartupActive) closeGuidedMalfunctionPanel();
    }

    // Broadcast updated state to any open detail windows
    broadcastState();
  }

  function newIdle() {
    guidedRecoveryExpected = 0;
    p3cam.guidedTarget = null;
    guidedWait80Start = 0; guidedWait80Done = false;
    guidedWait50Start = 0; guidedWait50Done = false;
    guidedPressure685Start = 0; guidedFeedwaterTripped = false;
    S = B.create(null, { mode: simMode });
    setLever(100);
    maxStage = -1;
    resultKey = '';
    lastLogN = -1;
    lastPriorityGrp = null;
    applyGuidedPrioritization(null, null);
  }

  // Expand / Collapse All systems groups
  const btnExp = $('btnExpandAll');
  if (btnExp) {
    btnExp.addEventListener('click', () => {
      groupBoxes.forEach(b => {
        b.classList.remove('collapsed');
        const h = b.querySelector('.grp-header');
        if (h) h.setAttribute('aria-expanded', 'true');
      });
    });
  }
  const btnCol = $('btnCollapseAll');
  if (btnCol) {
    btnCol.addEventListener('click', () => {
      groupBoxes.forEach(b => {
        b.classList.add('collapsed');
        const h = b.querySelector('.grp-header');
        if (h) h.setAttribute('aria-expanded', 'false');
      });
    });
  }

  // Update dynamic badges on collapsible headers
  function updateGroupBadges() {
    const bReactor = $('badge_grp_reactor');
    if (bReactor) {
      if (S.scram) {
        bReactor.textContent = 'TRIPPED';
        bReactor.className = 'grp-badge danger';
      } else if (S.ctl.slc && S.tank > 0 && S.ac) {
        bReactor.textContent = 'BORON INJ';
        bReactor.className = 'grp-badge warn';
      } else {
        bReactor.textContent = `${Math.round(clamp(100 - S.rod * 80, 20, 100))}% IN`;
        bReactor.className = 'grp-badge active';
      }
    }

    const bSteam = $('badge_grp_steam_and_condenser');
    if (bSteam) {
      if (!S.ctl.msiv) {
        bSteam.textContent = 'MSIV CLOSED';
        bSteam.className = 'grp-badge danger';
      } else if (S.qb > 5) {
        bSteam.textContent = 'BYPASS OPEN';
        bSteam.className = 'grp-badge warn';
      } else if (S.icOpen) {
        bSteam.textContent = 'IC ACTIVE';
        bSteam.className = 'grp-badge active';
      } else {
        bSteam.textContent = `MSIV OPEN · CW ${S.ctl.cw}`;
        bSteam.className = 'grp-badge active';
      }
    }

    const bFeed = $('badge_grp_feedwater_and_level');
    if (bFeed) {
      if (!S.fwOK) {
        bFeed.textContent = 'PUMP TRIP';
        bFeed.className = 'grp-badge danger';
      } else if (S.level < C.LVL_ALARM) {
        bFeed.textContent = `LOW ${S.level.toFixed(0)}%`;
        bFeed.className = 'grp-badge warn';
      } else {
        bFeed.textContent = `LVL ${S.level.toFixed(0)}%`;
        bFeed.className = 'grp-badge active';
      }
    }

    const bEmerg = $('badge_grp_emergency_cooling');
    if (bEmerg) {
      if (S.adsOn) {
        bEmerg.textContent = 'ADS ACTIVE';
        bEmerg.className = 'grp-badge danger';
      } else if (S.rcicOn) {
        bEmerg.textContent = 'RCIC RUNNING';
        bEmerg.className = 'grp-badge active';
      } else if (S.hpcfOn) {
        bEmerg.textContent = 'HPCF RUNNING';
        bEmerg.className = 'grp-badge active';
      } else if (S.qrhr > 0 || S.qsdc > 0) {
        bEmerg.textContent = `RHR ${S.ctl.rhr.toUpperCase()}`;
        bEmerg.className = 'grp-badge active';
      } else {
        bEmerg.textContent = 'STANDBY';
        bEmerg.className = 'grp-badge';
      }
    }

    const bCont = $('badge_grp_containment');
    if (bCont) {
      if (S.ctl.vent) {
        bCont.textContent = 'VENT OPEN';
        bCont.className = 'grp-badge warn';
      } else if (S.pc > C.PC_ALARM) {
        bCont.textContent = `${S.pc.toFixed(0)} kPa HIGH`;
        bCont.className = 'grp-badge danger';
      } else {
        bCont.textContent = `${S.pc.toFixed(0)} kPa`;
        bCont.className = 'grp-badge';
      }
    }

    const bPwr = $('badge_grp_electric_power');
    if (bPwr) {
      if (!S.ac) {
        bPwr.textContent = 'BLACKOUT';
        bPwr.className = 'grp-badge danger';
      } else if (S.edgRun || S.gtgRun) {
        bPwr.textContent = S.edgRun ? 'EDG RUNNING' : 'GTG RUNNING';
        bPwr.className = 'grp-badge warn';
      } else {
        bPwr.textContent = `GRID OK · DC ${S.batt.toFixed(0)}%`;
        bPwr.className = 'grp-badge active';
      }
    }

    const bFlt = $('badge_grp_malfunctions');
    if (bFlt) {
      const activeFaults = (!S.fwOK ? 1 : 0) + (S.turbTrip > 0 ? 1 : 0) + (!S.offsite ? 1 : 0) + (!S.sea ? 1 : 0) + (S.atws ? 1 : 0);
      if (activeFaults > 0) {
        bFlt.textContent = `${activeFaults} ACTIVE`;
        bFlt.className = 'grp-badge danger';
      } else {
        bFlt.textContent = 'READY';
        bFlt.className = 'grp-badge';
      }
    }
  }

  // Intro Modal Management: clean, dismissible, non-obstructive (hidden by default)
  let introDismissed = true;
  function updateIntroModal() {
    const wrap = $('introModalWrap');
    if (wrap) {
      wrap.hidden = introDismissed;
    }
  }

  const introClose = $('introClose');
  if (introClose) {
    introClose.addEventListener('click', () => {
      introDismissed = true;
      updateIntroModal();
    });
  }

  const introModalWrap = $('introModalWrap');
  if (introModalWrap) {
    introModalWrap.addEventListener('click', e => {
      if (e.target === introModalWrap) {
        introDismissed = true;
        updateIntroModal();
      }
    });
  }

  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !introDismissed) {
        introDismissed = true;
        updateIntroModal();
      }
    });
  }

  const btnStartModal = $('btnStartModal');
  if (btnStartModal) {
    btnStartModal.addEventListener('click', () => {
      introDismissed = true;
      updateIntroModal();
      $('start').click();
    });
  }

  // The shift brief is no longer a header button; the landing page's "Take the controls" opens it.
  window.__openShiftBrief = () => {
    introDismissed = false;
    updateIntroModal();
  };

  // Mode picker keeps experience selection separate from the 2D / 3D environment.
  let pendingExperience = simMode.startsWith('free') ? 'free' : 'guided';
  const modeEnvOptions = $('modeEnvOptions');
  const oGModal = $('oGuidedModal'), oFModal = $('oFreeModal');
  function syncModeButtons() {
    press($('oGuided'), simMode === 'guided' || simMode === 'advanced');
    press($('oFree'), simMode.startsWith('free'));
    press($('oBasic'), simMode === 'guided' || simMode === 'free-basic');
    press($('oAdvanced'), simMode === 'advanced' || simMode === 'free-advanced');
    if (oGModal) press(oGModal, simMode === 'guided');
    if (oFModal) press(oFModal, simMode.startsWith('free'));
  }

  function chooseExperience(mode) {
    pendingExperience = mode;
    if (modeEnvOptions) modeEnvOptions.hidden = false;
    press($('oGuided'), mode === 'guided');
    press($('oFree'), mode === 'free');
  }

  $('oGuided').addEventListener('click', () => chooseExperience('guided'));
  $('oFree').addEventListener('click', () => chooseExperience('free'));
  $('oBasic').addEventListener('click', () => {
    if (modeEnvOptions) modeEnvOptions.hidden = true;
    setSimMode(pendingExperience === 'free' ? 'free-basic' : 'guided');
  });
  $('oAdvanced').addEventListener('click', () => {
    if (modeEnvOptions) modeEnvOptions.hidden = true;
    setSimMode(pendingExperience === 'free' ? 'free-advanced' : 'advanced');
  });

  function setSimMode(newMode) {
    if (!['guided', 'advanced', 'free', 'free-basic', 'free-advanced'].includes(newMode)) return;
    simMode = newMode;
    S.mode = simMode;
    S.free = simMode === 'free' || simMode.startsWith('free-');
    // A mode change always starts from a clean scenario state.
    recoveryActionExpected = 1;
    guidedRecoveryExpected = 0;
    selectedGuideStep = -1;
    newIdle();
    // Basic modes start with the 3D plant overview; Advanced modes are 3D throughout.
    if (window.__setPlantMode) window.__setPlantMode('3d');
    // Basic modes keep the component toolbar for selecting 2D subsystems.
    // Advanced modes keep the toolbar for 3D and pop-out detail controls.
    const pModeBtn = $('pMode');
    if (pModeBtn) pModeBtn.hidden = !(simMode === 'guided' || simMode === 'free-basic');
    const proPanel = $('proAnnPanel'), btnPro = $('btnProMode');
    if (proPanel && btnPro) {
      proPanel.style.display = 'none';
      btnPro.classList.remove('active');
    }
    syncModeButtons();
    if (selectedSub) renderInspector(true);
  }

  if (oGModal) oGModal.addEventListener('click', () => setSimMode('guided'));
  if (oFModal) oFModal.addEventListener('click', () => setSimMode('free'));
  syncModeButtons();

  /* ---- Pro Annunciators Toggle ---- */
  const btnPro = $('btnProMode'), proPanel = $('proAnnPanel');
  if (btnPro && proPanel) {
    btnPro.addEventListener('click', () => {
      const isShowing = proPanel.style.display !== 'none';
      proPanel.style.display = isShowing ? 'none' : '';
      btnPro.classList.toggle('active', !isShowing);
    });
  }

  $('result').addEventListener('click', e => {
    if (e.target && e.target.id === 'toIdle') newIdle();
  });

  $('start').addEventListener('click', () => {
    introDismissed = true;
    updateIntroModal();
    const P = S.phase, now = performance.now();
    if (P === 'heatup' || P === 'power' || P === 'grid' || P === 'free') {
      if (now > confirmT) {
        confirmT = now + 3000;
        return;
      }
    }
    confirmT = 0;
    guidedRecoveryExpected = 0;
    p3cam.guidedTarget = null;
    guidedWait80Start = 0; guidedWait80Done = false;
    guidedWait50Start = 0; guidedWait50Done = false;
    guidedPressure685Start = 0; guidedFeedwaterTripped = false;
    S = B.create(null, { mode: simMode });
    B.start(S);
    setLever(100);
    maxStage = 0;
    resultKey = '';
    lastLogN = -1;
    lastPriorityGrp = null;
    applyGuidedPrioritization(null, null);
    lever.focus({ preventScroll: true });
  });

  /* ---- Right Column ----
     Column 3 used to have four tabs (Systems / Guide / Log / Split). Only the event log is left,
     and it's always visible under the dials, so there's no tab switching to wire up any more. */

  // Tally for isolation condenser
  function icTally() {
    if (S.t < icLastT) icE = 0;
    icLastT = S.t;
    if (S.icOpen) icE += S.qic * 0.05;
  }

  /* ---- Simulation Main Loop ---- */
  let last = performance.now(), acc = 0;
  function frame(now) {
    acc += Math.min(0.5, ((now - last) / 1000) * simSpeed);
    last = now;
    while (acc >= 0.05) {
      B.step(S, 0.05);
      acc -= 0.05;
      icTally();
    }
    render();
    requestAnimationFrame(frame);

  }

  const factEl = $('fact');
  if (factEl) {
    let factI = 0;
    factEl.innerHTML = FACTS[0];
    setInterval(() => {
      factI = (factI + 1) % FACTS.length;
      factEl.innerHTML = FACTS[factI];
    }, 14000);
  }

  requestAnimationFrame(frame);

  // Keep simulation advancing & broadcasting when index.html is in a background tab
  setInterval(() => {
    if (document.hidden) {
      const now = performance.now();
      let dt = Math.min(0.5, ((now - last) / 1000) * simSpeed);
      last = now;
      while (dt >= 0.05) {
        B.step(S, 0.05);
        dt -= 0.05;
        icTally();
      }
    }
    broadcastState();
  }, 250);

  // Expose global for window.opener in detail windows
  window.__bwr = {
    get S() { return S; },
    get icE() { return icE; },
    setLever,
    openDetailWindow,
    selectDetailSubpart(part, tag, options) {
      openDetailWindow(part, options);
      if (channel) {
        try { channel.postMessage({ type: 'SELECT_SUBPART', part, tag }); } catch (err) {}
      }
      if (detailWindowRef && !detailWindowRef.closed) {
        try { detailWindowRef.postMessage({ type: 'SELECT_SUBPART', part, tag }, '*'); } catch (err) {}
      }
    },
    summary() { return B.summary(S); },
    selectSubsystem,
    setExperience(experience) {
      const map = { 'guided-basic': 'guided', 'guided-advanced': 'advanced', 'free-basic': 'free-basic', 'free-advanced': 'free-advanced' };
      setSimMode(map[experience] || 'guided');
      newIdle();
      if (window.__setPlantMode) window.__setPlantMode('3d');
      render();
    },
    // Opening scenario for every experience, started from "Take the controls":
    //   Guided (Basic / Advanced) and Basic Free Play: SCRAM, shutdown, two-step recovery, manual restart.
    //   Advanced Free Play: a fault, but the reactor keeps running and the operator decides what to do.
    // Guided gets the full instruction card; Basic Free Play gets short prompts; Advanced Free Play none.
    startScramScenario() {
      const mode = simMode;
      S = B.create(300, { mode });
      S.ctl.rodCmd = 100;
      S.ctl.slc = false;
      S.ctl.rcic = 'auto'; S.ctl.hpcf = 'auto';
      S.phase = 'idle';
      S.ctl.rcic = 'auto'; S.ctl.hpcf = 'auto';
      recoveryActionExpected = 1; previousGuidedRecoveryStep = 0; guidedRecoveryExpected = 0;
      guideToast = ''; guideWarn = ''; guideKey = '';
      guidedWait80Start = 0; guidedWait80Done = false;
      guidedWait50Start = 0; guidedWait50Done = false;
      guidedPressure685Start = 0; guidedFeedwaterTripped = false;
      setLever(S.ctl.rodCmd);
      if (mode === 'free-advanced') {
        B.inject(S, 'fw');
        B.log(S, 'Abnormal condition: feedwater pump tripped. The reactor is still online. Investigate and correct it.', 'warn');
      } else {
        setLever(100);
        B.log(S, 'Plant ready for startup. Rods are fully inserted and boron is OFF.', 'ok');
      }
      selectSubsystem(null);
      render();
    },
    startNewRun() {
      newIdle();
      const pModeBtn = $('pMode');
      if (pModeBtn) pModeBtn.hidden = false;
      // Restart returns to the 3D plant overview for Basic and Advanced modes.
      if (window.__setPlantMode) window.__setPlantMode('3d');
      syncModeButtons();
      $('start').click();
    },
    // Startup demo: restart the plant at one of five named stages.
    jumpToStage(stage) {
      guidedRecoveryExpected = 0;
      selectedGuideStep = Math.max(0, Math.min(4, stage | 0));
      p3cam.guidedTarget = null;
      guidedWait80Start = 0; guidedWait80Done = false;
      guidedWait50Start = 0; guidedWait50Done = false;
      guidedPressure685Start = 0; guidedFeedwaterTripped = false;
      S = B.create(null, { mode: simMode });
      if (stage === 0) {
        S.phase = 'idle';
        S.ctl.rodCmd = 100;
        S.pw = 0;
        S.pw = 0;
        S.pth = 0;
        S.mwe = 0;
        S.Tc = 30;
        S.p = 0.10;
        S.turbOn = false;
        S.vac = 0;
        setLever(100);
      } else if (stage === 1) {
        Object.assign(S, { phase: 'heatup', Tc: 100, tcPrev: 100, p: 0.12, pth: 2, pw: 0.02, steam: 0, rod: 0.12, rate: 18, vac: 0, turbOn: false });
        S.ctl.rodCmd = 80;
        S.icOpen = true;
        S.qic = 38;
        setLever(80);
      } else if (stage === 2) {
        Object.assign(S, { phase: 'heatup', disp: 300, Tc: 275, tcPrev: 275, p: 6.62, pth: 104, pw: 0.12, steam: 0.1, rod: 0.8, rate: 0, vac: 4.5, vacT: 0, turbOn: false });
        S.ctl.rodCmd = 20;
        S.icOpen = true;
        S.qic = 38;
        setLever(20);
      } else if (stage === 3) {
        Object.assign(S, { phase: 'power', disp: 300, Tc: 285.2, tcPrev: 285.2, p: 6.82, pth: 104, pw: 0.12, steam: 0.1, rod: 0.55, rate: 0, vac: 4.5, vacT: 0 });
        S.ctl.rodCmd = 20;
        S.icOpen = true;
        S.qic = 38;
        setLever(20);
      } else if (stage >= 4) {
        Object.assign(S, { phase: 'grid', g: 0, segI: -1, fwAt: 20, tuWarn: 132, disp: 300, pw: 1, steam: 1, h: 0.06, rod: 1, Tc: 287.4, tcPrev: 287.4, p: 7.17, pth: 870, qt: 870, mwe: 300, rpm: 1500, vac: 5, turbOn: true, rate: 0 });
        S.ctl.rodCmd = 20;
        S.icOpen = true;
        S.qic = 38;
        setLever(20);
      }
      maxStage = 0; resultKey = ''; lastLogN = -1; confirmT = 0;
      lastPriorityGrp = null;
      applyGuidedPrioritization(null, null);
      render();
    },
    finishChallenge(kind, success) {
      if (!success) return;
      if (kind === 'feedwater') { S.fwOK = true; B.log(S, 'Feedwater stabilized. Main pump restored after operator intervention.', 'ok'); }
      else if (kind === 'earthquake') B.log(S, 'Shutdown verified: fuel covered and passive cooling removing decay heat.', 'ok');
      else B.log(S, 'Grid demand met. Stable electrical output confirmed.', 'ok');
    },
    startChallenge(kind) {
      S = B.create(300, { mode: simMode });
      B.log(S, 'Scenario began with the plant at operating temperature and synchronized to the grid.', 'info');
      Object.assign(S, { phase: 'free', pw: 1, steam: 1, h: 0.06, rod: 0.665, Tc: 287.4, tcPrev: 287.4, p: 7.17, pth: 870, qt: 855, mwe: 298, rpm: 1500, vac: 5, turbOn: true, rate: 0 });
      S.ctl.rodCmd = 20;
      S.ctl.rcic = 'auto'; S.ctl.hpcf = 'auto';
      if (kind === 'feedwater') { B.inject(S, 'fw'); B.log(S, 'Restore feedwater: reduce demand to 45% or below.', 'warn'); }
      else if (kind === 'earthquake') { B.scramNow(S); B.log(S, 'EARTHQUAKE SCRAM: verify shutdown, water inventory and passive cooling.', 'alarm'); }
      else { S.disp = 300; setLever(Math.round(100 * B.rodForSteam(1))); B.log(S, 'GRID DEMAND SPIKE: output is being requested at 300 MWe. Raise demand steadily.', 'warn'); }
      maxStage = 0; resultKey = ''; lastLogN = -1;
      if (window.__setPlantMode) window.__setPlantMode('3d');
      const pModeBtn = $('pMode');
      if (pModeBtn) pModeBtn.hidden = !(simMode === 'free-basic');
      syncModeButtons(); render();
    },
    tick(seconds) { for (let t = 0; t < seconds; t += 0.05) B.step(S, 0.05); render(); }
  };
})();
