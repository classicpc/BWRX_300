/* BWRX-300 Component Detail Window Controller
   Handles live data synchronization with main control room via BroadcastChannel and window.opener */
(function () {
  'use strict';

  const B = window.BWR;
  const V = window.BWR_Views;
  const C = B.C;
  const clamp = B.clamp;

  let currentPart = 'rpv';
  let S = null;
  let icE = 0;
  let isConnected = false;

  // Read URL param
  const urlParams = new URLSearchParams(window.location.search);
  const partParam = urlParams.get('part');
  const requestedView = urlParams.get('view');
  const stayMain = urlParams.get('stayMain') === '1';
  if (['rpv', 'turb', 'cond', 'ic'].includes(partParam)) {
    currentPart = partParam;
  }

  // Setup BroadcastChannel for cross-window real-time communication
  let channel = null;
  try {
    channel = new BroadcastChannel('bwrx300_sim_channel');
    channel.onmessage = e => {
      if (e.data) {
        if (e.data.type === 'STATE_UPDATE') {
          S = e.data.state;
          icE = e.data.icE || 0;
          setConnected(true);
        } else if (e.data.type === 'NAVIGATE_PART' && e.data.part) {
          switchPart(e.data.part);
          if (e.data.view === 'schematic') showSchematicForCurrentPart();
          else if (e.data.view === 'cutaway') lockDetailMode('cutaway');
        } else if (e.data.type === 'SELECT_SUBPART' && e.data.part && e.data.tag) {
          switchPart(e.data.part);
          const cfg = viewConfigs[e.data.part];
          if (cfg && cfg.cardsData && cfg.cardsData.some(card => card[0] === e.data.tag)) {
            selectSubpart(cfg, e.data.tag);
          }
        }
      }
    };
    channel.postMessage({ type: 'REQUEST_STATE' });
  } catch (err) {
    console.warn('BroadcastChannel unavailable:', err);
  }

  // Also listen for direct postMessage from window.opener
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('message', e => {
      if (e.data && e.data.type === 'NAVIGATE_PART' && e.data.part) {
        switchPart(e.data.part);
        if (e.data.view === 'schematic') showSchematicForCurrentPart();
        else if (e.data.view === 'cutaway') lockDetailMode('cutaway');
      } else if (e.data && e.data.type === 'SELECT_SUBPART' && e.data.part && e.data.tag) {
        switchPart(e.data.part);
        const cfg = viewConfigs[e.data.part];
        if (cfg && cfg.cardsData && cfg.cardsData.some(card => card[0] === e.data.tag)) {
          selectSubpart(cfg, e.data.tag);
        }

        function returnFocusToMain() {
          if (!stayMain) return;
          let attempts = 0;
          const tryFocusMain = () => {
            attempts += 1;
            try {
              if (window.opener && !window.opener.closed) {
                window.opener.focus();
                window.blur();
              }
            } catch (e) {}
            if (attempts < 5) window.setTimeout(tryFocusMain, 60);
          };
          window.setTimeout(tryFocusMain, 0);
        }
      }
    });
  }

  function setConnected(connected) {
    isConnected = connected;
    const dot = document.getElementById('syncDot');
    const txt = document.getElementById('syncText');
    if (dot && txt) {
      if (connected) {
        dot.className = 'status-dot';
        txt.textContent = 'LIVE SYNCED TO CONTROL ROOM';
      } else {
        dot.className = 'status-dot disconnected';
        txt.textContent = 'STANDALONE PREVIEW';
      }

      returnFocusToMain();
    }
  }

  // Fallback to localStorage snapshot or local demo state if opened standalone
  function checkState() {
    if (window.opener && window.opener.__bwr && window.opener.__bwr.S) {
      S = window.opener.__bwr.S;
      if (typeof window.opener.__bwr.icE === 'number') {
        icE = window.opener.__bwr.icE;
      }
      setConnected(true);
      return;
    }
    try {
      const raw = localStorage.getItem('bwrx300_sim_state');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.state && (Date.now() - (parsed.ts || 0) < 5000)) {
          if (!isConnected) {
            S = parsed.state;
            icE = parsed.icE || 0;
            setConnected(true);
          }
          return;
        }
      }
    } catch (e) {}
    if (!S) {
      // Create a running demo state for standalone viewing
      S = B.create(null, { free: false });
      S.phase = 'power';
      S.pw = 1.0;
      S.pth = C.MWT;
      S.mwe = 300;
      S.p = 7.0;
      S.Tc = 286;
      S.turbOn = true;
      S.turbTrip = 0;
      S.qt = C.MWT;
      S.rpm = 1500;
      S.vac = 5.2;
      S.icOpen = true;
      S.qic = 38.0;
      icE = 125000;
      S.sea = true;
      if (!S.ctl) S.ctl = {};
      S.ctl.cw = 3;
      S.ctl.lakeT = 14;
      S.ctl.msiv = true;
      setConnected(false);
    }
  }

  // UI elements & view switching
  const views = {
    rpv: document.getElementById('rview'),
    turb: document.getElementById('tview'),
    cond: document.getElementById('cview'),
    ic: document.getElementById('iview')
  };

  const navBtns = {
    rpv: document.getElementById('btnNavRpv'),
    turb: document.getElementById('btnNavTurb'),
    cond: document.getElementById('btnNavCond'),
    ic: document.getElementById('btnNavIC')
  };

  function showSchematicForCurrentPart() {
    const cfg = viewConfigs[currentPart];
    if (!cfg || !cfg.svgId) return;
    const cv = document.getElementById(cfg.cvId);
    const svgEl = document.getElementById(cfg.svgId);
    const btnSchem = cfg.btnSchem ? document.getElementById(cfg.btnSchem) : null;
    cfg.cam.isSchem = true;
    if (cv) cv.style.display = 'none';
    if (svgEl) svgEl.style.display = 'block';
    if (btnSchem) {
      btnSchem.setAttribute('aria-pressed', 'true');
      btnSchem.textContent = '3D Cutaway';
    }
    lockDetailMode('schematic');
  }

  function lockDetailMode(mode) {
    Object.keys(viewConfigs).forEach(k => {
      const cfg = viewConfigs[k];
      const cv = document.getElementById(cfg.cvId);
      const svgEl = document.getElementById(cfg.svgId);
      const btnSchem = cfg.btnSchem ? document.getElementById(cfg.btnSchem) : null;
      const ids = [cfg.btnL, cfg.btnR, cfg.btnCut, cfg.btnLab].concat(
        cfg.presetBtns ? cfg.presetBtns.map(a => a[0]) : []
      );
      ids.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.hidden = mode === 'schematic';
      });
      if (btnSchem) {
        btnSchem.hidden = mode === 'schematic';
        if (mode === 'cutaway') {
          btnSchem.hidden = true;
        }
      }
      cfg.cam.isSchem = mode === 'schematic';
      if (mode === 'schematic') {
        if (cv) cv.style.display = 'none';
        if (svgEl) svgEl.style.display = 'block';
      } else {
        if (cv) cv.style.display = 'block';
        if (svgEl) svgEl.style.display = 'none';
      }
    });
  }

  function switchPart(part) {
    currentPart = part;
    Object.keys(views).forEach(k => {
      if (views[k]) {
        if (k === part) views[k].removeAttribute('hidden');
        else views[k].setAttribute('hidden', '');
      }
      if (navBtns[k]) {
        if (k === part) navBtns[k].classList.add('active');
        else navBtns[k].classList.remove('active');
      }
    });
    // Update window title
    const titles = {
      rpv: 'Reactor Pressure Vessel (RPV) - BWRX-300',
      turb: 'Turbine Hall & Generator - BWRX-300',
      cond: 'Main Condenser & Lake Ontario - BWRX-300',
      ic: 'Isolation Condenser System - BWRX-300'
    };
    document.title = titles[part] || 'BWRX-300 Detail View';
    if (typeof renderSubpartBar === 'function') renderSubpartBar(part);
    if (requestedView === 'schematic') lockDetailMode('schematic');
    else if (requestedView === 'cutaway') lockDetailMode('cutaway');
    if (typeof updateDetailPopup === 'function') {
      updateDetailPopup();
      const cfg = viewConfigs[part];
      if (cfg && cfg.cam.sel) positionDetailPopup(cfg, cfg.cam.sel);
    }
  }

  // Bind nav buttons
  Object.keys(navBtns).forEach(k => {
    if (navBtns[k]) {
      navBtns[k].addEventListener('click', () => switchPart(k));
    }
  });

  // Second Screen & Display actions
  const btnFs = document.getElementById('btnFullscreen');
  if (btnFs) {
    btnFs.addEventListener('click', () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
        btnFs.textContent = '⛶ Exit Fullscreen';
      } else {
        document.exitFullscreen().catch(() => {});
        btnFs.textContent = '⛶ Fullscreen';
      }
    });
  }

  const btnMove = document.getElementById('btnMoveScreen');
  if (btnMove) {
    btnMove.addEventListener('click', async () => {
      // 1. If getScreenDetails is supported, use exact other display coordinates
      if ('getScreenDetails' in window) {
        try {
          const details = await window.getScreenDetails();
          if (details && details.screens && details.screens.length > 1) {
            const other = details.screens.find(s => s !== details.currentScreen) || details.screens[1];
            if (other) {
              window.moveTo(other.availLeft, other.availTop);
              window.resizeTo(other.availWidth, other.availHeight);
              return;
            }
          }
        } catch (e) {}
      }

      // 2. Coordinate fallback
      const curX = window.screenLeft !== undefined ? window.screenLeft : (window.screenX || 0);
      const sWidth = window.screen.width;
      if (curX >= 0 && curX < (sWidth - 100)) {
        window.moveTo(sWidth + 40, 40);
        window.resizeTo(window.screen.availWidth || 1200, window.screen.availHeight || 800);
      } else {
        window.moveTo(40, 40);
        window.resizeTo(window.screen.availWidth || 1200, window.screen.availHeight || 800);
      }
    });
  }

  // 3D View Configurations for all plant rooms
  const p3still = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const viewConfigs = {
    rpv: {
      cvId: 'rc',
      svgId: 'rsvg',
      cardsId: 'rcards',
      cardsData: V.RCARDS,
      presets: V.RPRE,
      presetBtns: [['rWhole', 'whole'], ['rCore', 'core'], ['rTop', 'top'], ['rBot', 'bot']],
      btnL: 'rL', btnR: 'rR', btnCut: 'rCut', btnLab: 'rLab', btnSchem: 'rSchem', btnAct: 'rAct',
      cam: { yaw: -0.5, pitch: 0.35, cy: 7.6, span: 27.8, tcy: 7.6, tspan: 27.8, sel: null, labels: true, cut: true, isSchem: false },
      draw3D: (ctx, W, H, dpr, t, cam) => V.p3Rpv(ctx, W, H, dpr, t, S, C, (window.BWR_3D && window.BWR_3D.coreColor), cam, p3still),
      draw2D: () => V.renderRpv(S, document)
    },
    turb: {
      cvId: 'tc',
      svgId: 'tsvg',
      cardsId: 'tcards',
      cardsData: V.TCARDS,
      presets: V.TPRE,
      presetBtns: [['tWhole', 'whole'], ['tHp', 'hp'], ['tMsr', 'msr'], ['tGen', 'gen']],
      btnL: 'tL', btnR: 'tR', btnCut: 'tCut', btnLab: 'tLab', btnSchem: 'tSchem', btnAct: 'tAct',
      cam: { yaw: -0.6, pitch: 0.35, cy: 7.5, span: 26.0, tcy: 7.5, tspan: 26.0, sel: null, labels: true, cut: true, isSchem: false },
      draw3D: (ctx, W, H, dpr, t, cam) => V.p3Turbine(ctx, W, H, dpr, t, S, C, cam, p3still),
      draw2D: () => V.renderTurbine(S, document)
    },
    cond: {
      cvId: 'cc',
      svgId: 'csvg',
      cardsId: 'ccards',
      cardsData: V.CCARDS,
      presets: V.CPRE,
      presetBtns: [['cWhole', 'whole'], ['cTubes', 'tubes'], ['cHot', 'hotwell'], ['cCw', 'cw']],
      btnL: 'cL', btnR: 'cR', btnCut: 'cCut', btnLab: 'cLab', btnSchem: 'cSchem', btnAct: 'cAct',
      cam: { yaw: -0.55, pitch: 0.35, cy: 3.5, span: 20.0, tcy: 3.5, tspan: 20.0, sel: null, labels: true, cut: true, isSchem: false },
      draw3D: (ctx, W, H, dpr, t, cam) => V.p3Condenser(ctx, W, H, dpr, t, S, C, cam, p3still),
      draw2D: () => V.renderCondenser(S, document)
    },
    ic: {
      cvId: 'ic_c',
      svgId: 'isvg',
      cardsId: 'iccards',
      cardsData: V.ICARDS,
      presets: V.IPRE,
      presetBtns: [['iWhole', 'whole'], ['iPool', 'pool'], ['iTubes', 'tubes'], ['iValves', 'valves']],
      btnL: 'iL', btnR: 'iR', btnCut: 'iCut', btnLab: 'iLab', btnSchem: 'iSchem', btnAct: 'iAct',
      cam: { yaw: -0.55, pitch: 0.35, cy: 24.0, span: 22.0, tcy: 24.0, tspan: 22.0, sel: null, labels: true, cut: true, isSchem: false },
      draw3D: (ctx, W, H, dpr, t, cam) => V.p3IC(ctx, W, H, dpr, t, S, C, cam, p3still, icE),
      draw2D: () => V.renderIC(S, icE, document)
    }
  };

  function findCard(cfg, tag) {
    if (!cfg || !cfg.cardsData || !tag) return null;
    return cfg.cardsData.find(c => c[0] === tag) || null;
  }

  function selectSubpart(cfg, tag, clientX, clientY) {
    if (!cfg) return;
    cfg.cam.sel = (cfg.cam.sel === tag) ? null : tag;
    const card = findCard(cfg, cfg.cam.sel);
    if (card && cfg.presets && cfg.presets[card[2]]) {
      cfg.cam.tcy = cfg.presets[card[2]][0];
      cfg.cam.tspan = cfg.presets[card[2]][1];
    }
    renderSubpartBar(currentPart);
    updateDetailPopup();
    if (cfg.cam.sel) positionDetailPopup(cfg, tag, clientX, clientY);
  }

  function positionDetailPopup(cfg, tag, clientX, clientY) {
    const pop = document.getElementById('detailPopup');
    const body = views[currentPart]?.querySelector('.view-body');
    const visual = body?.querySelector('.visual-area');
    const canvas = document.getElementById(cfg.cvId);
    if (!pop || !body || !visual || !canvas) return;
    const previousBody = pop.closest('.view-body');
    if (previousBody && previousBody !== body) previousBody.classList.remove('has-detail-popup');
    body.appendChild(pop);
    body.classList.add('has-detail-popup');
    const visualRect = visual.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    const anchors = (cfg.cam.hitRegions || []).filter(region => region.tag === tag);
    const anchor = anchors.slice().sort((a, b) =>
      (a.x1 - a.x0) * (a.y1 - a.y0) - (b.x1 - b.x0) * (b.y1 - b.y0)
    )[0];
    const cardIndex = cfg.cardsData.findIndex(card => card[0] === tag);
    const fallbackX = canvasRect.left + canvasRect.width * (cardIndex % 2 === 0 ? 0.34 : 0.66);
    const partX = Number.isFinite(clientX)
      ? clientX
      : anchor ? canvasRect.left + (anchor.x0 + anchor.x1) / 2 : fallbackX;
    pop.dataset.side = partX < visualRect.left + visualRect.width / 2 ? 'right' : 'left';
    pop.style.left = '';
    pop.style.top = '';
    pop.style.right = '';
    pop.style.bottom = '';
  }

  function renderSubpartBar(part) {
    const bar = document.getElementById('subpartBar');
    const cfg = viewConfigs[part];
    if (!bar || !cfg || !cfg.cardsData) return;
    bar.innerHTML = '<span class="subpart-bar-hint">CLICK PART OR LABEL TO INSPECT:</span>';
    cfg.cardsData.forEach(c => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'subpart-pill';
      btn.textContent = c[1];
      btn.setAttribute('aria-pressed', cfg.cam.sel === c[0] ? 'true' : 'false');
      btn.addEventListener('click', () => selectSubpart(cfg, c[0]));
      bar.appendChild(btn);
    });
  }

  function updateDetailPopup() {
    const pop = document.getElementById('detailPopup');
    if (!pop) return;
    const cfg = viewConfigs[currentPart];
    const card = cfg && cfg.cam.sel ? findCard(cfg, cfg.cam.sel) : null;
    if (!card) {
      pop.hidden = true;
      pop.closest('.view-body')?.classList.remove('has-detail-popup');
      return;
    }
    pop.hidden = false;
    const titleEl = document.getElementById('dpTitle');
    const valEl = document.getElementById('dpVal');
    const descEl = document.getElementById('dpDesc');
    if (titleEl) titleEl.textContent = card[1];
    if (valEl && S) valEl.textContent = card[3](S, currentPart === 'rpv' ? (S.tripT || 0) : (currentPart === 'ic' ? icE : 0));
    if (descEl) descEl.textContent = card[4];
  }

  const dpClose = document.getElementById('dpClose');
  if (dpClose) dpClose.addEventListener('click', () => {
    const cfg = viewConfigs[currentPart];
    if (cfg) selectSubpart(cfg, cfg.cam.sel);
  });
  const dpPrev = document.getElementById('dpPrev');
  if (dpPrev) dpPrev.addEventListener('click', () => {
    const cfg = viewConfigs[currentPart];
    if (!cfg || !cfg.cardsData) return;
    const idx = cfg.cardsData.findIndex(c => c[0] === cfg.cam.sel);
    const prev = cfg.cardsData[(idx - 1 + cfg.cardsData.length) % cfg.cardsData.length];
    cfg.cam.sel = null;
    selectSubpart(cfg, prev[0]);
  });
  const dpNext = document.getElementById('dpNext');
  if (dpNext) dpNext.addEventListener('click', () => {
    const cfg = viewConfigs[currentPart];
    if (!cfg || !cfg.cardsData) return;
    const idx = cfg.cardsData.findIndex(c => c[0] === cfg.cam.sel);
    const next = cfg.cardsData[(idx + 1) % cfg.cardsData.length];
    cfg.cam.sel = null;
    selectSubpart(cfg, next[0]);
  });
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      const cfg = viewConfigs[currentPart];
      if (cfg && cfg.cam.sel) selectSubpart(cfg, cfg.cam.sel);
    }
  });

  function initCards(cfg) {
    // Cards are now displayed on-demand as pop-ups via subpart bar & 3D clicks
    renderSubpartBar(currentPart);
  }

  function initCanvas(cfg) {
    const cv = document.getElementById(cfg.cvId);
    if (!cv) return;
    let drag = null;
    let hasDragged = false;

    const hitAt = e => {
      const r = cv.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const x = (e.clientX - r.left) * (cv.width / dpr / r.width), y = (e.clientY - r.top) * (cv.height / dpr / r.height);
      const regs = cfg.cam.hitRegions || [];
      for (const h of regs) {
        if (x >= h.x0 && x <= h.x1 && y >= h.y0 && y <= h.y1) return h.tag;
      }
      return null;
    };

    cv.addEventListener('pointerdown', e => {
      hasDragged = false;
      drag = { x: e.clientX, y: e.clientY, yaw: cfg.cam.yaw, pitch: cfg.cam.pitch };
      try { cv.setPointerCapture(e.pointerId); } catch (x) {}
    });
    cv.addEventListener('pointermove', e => {
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 5) hasDragged = true;
        cfg.cam.yaw = drag.yaw + dx * 0.008;
        if (e.pointerType === 'mouse') cfg.cam.pitch = clamp(drag.pitch + dy * 0.006, 0.05, 1.2);
        cv.style.cursor = 'grabbing';
      } else {
        cv.style.cursor = hitAt(e) ? 'pointer' : 'grab';
      }
    });
    ['pointerup', 'pointercancel'].forEach(ev => cv.addEventListener(ev, () => {
      drag = null;
      cv.style.cursor = 'grab';
    }));
    cv.addEventListener('click', e => {
      if (hasDragged) return;
      const tag = hitAt(e);
      if (tag) selectSubpart(cfg, tag, e.clientX, e.clientY);
    });

    const btnL = document.getElementById(cfg.btnL);
    if (btnL) btnL.addEventListener('click', () => { cfg.cam.yaw -= 0.3; });

    const btnR = document.getElementById(cfg.btnR);
    if (btnR) btnR.addEventListener('click', () => { cfg.cam.yaw += 0.3; });

    if (cfg.presetBtns) {
      cfg.presetBtns.forEach(a => {
        const btn = document.getElementById(a[0]);
        if (btn) btn.addEventListener('click', () => {
          if (cfg.presets && cfg.presets[a[1]]) {
            cfg.cam.tcy = cfg.presets[a[1]][0];
            cfg.cam.tspan = cfg.presets[a[1]][1];
          }
        });
      });
    }

    const btnCut = document.getElementById(cfg.btnCut);
    if (btnCut) btnCut.addEventListener('click', () => {
      cfg.cam.cut = !cfg.cam.cut;
      btnCut.setAttribute('aria-pressed', cfg.cam.cut ? 'true' : 'false');
    });

    const btnLab = document.getElementById(cfg.btnLab);
    if (btnLab) btnLab.addEventListener('click', () => {
      cfg.cam.labels = !cfg.cam.labels;
      btnLab.setAttribute('aria-pressed', cfg.cam.labels ? 'true' : 'false');
    });

    if (cfg.btnSchem && cfg.svgId) {
      const btnSchem = document.getElementById(cfg.btnSchem);
      const svgEl = document.getElementById(cfg.svgId);
      if (btnSchem && svgEl) {
        btnSchem.addEventListener('click', () => {
          cfg.cam.isSchem = !cfg.cam.isSchem;
          btnSchem.setAttribute('aria-pressed', cfg.cam.isSchem ? 'true' : 'false');
          btnSchem.textContent = cfg.cam.isSchem ? '3D Cutaway' : 'Schematic';
          if (cfg.cam.isSchem) {
            cv.style.display = 'none';
            svgEl.style.display = 'block';
          } else {
            cv.style.display = 'block';
            svgEl.style.display = 'none';
          }
        });
      }
    }

    if (cfg.btnAct) {
      const btnAct = document.getElementById(cfg.btnAct);
      if (btnAct) {
        btnAct.addEventListener('click', () => {
          if (!S) return;
          if (cfg.btnAct === 'rAct') {
            S.scram = !S.scram;
            if (S.scram) {
              S.rod = 0;
              S.pw = 0.001;
              S.pth = Math.max((S.h || 0.06) * C.MWT, 52);
            } else {
              S.rod = 0.38;
              S.pw = 1.0;
              S.pth = C.MWT;
            }
          } else if (cfg.btnAct === 'tAct') {
            const on = S.turbOn && S.turbTrip <= 0;
            if (on) {
              S.turbOn = false;
              S.turbTrip = 1;
              S.rpm = 0;
              S.mwe = 0;
            } else {
              S.turbOn = true;
              S.turbTrip = 0;
              S.rpm = 1500;
              S.mwe = 300;
            }
          } else if (cfg.btnAct === 'cAct') {
            if (!S.ctl) S.ctl = {};
            const running = S.sea && ((S.ctl.cw || 0) > 0);
            if (running) {
              S.sea = false;
              S.ctl.cw = 0;
              S.vac = 42.0;
            } else {
              S.sea = true;
              S.ctl.cw = 3;
              S.vac = 5.2;
            }
          } else if (cfg.btnAct === 'iAct') {
            S.icOpen = !S.icOpen;
            if (S.icOpen) {
              if (!S.qic || S.qic < 5) S.qic = 38.0;
            } else {
              S.qic = 0;
            }
          }
          updateTelemetryBanner();
        });
      }
    }
  }

  function drawView(key) {
    const cfg = viewConfigs[key];
    if (!cfg) return;

    if (cfg.cam.isSchem) {
      if (cfg.draw2D) cfg.draw2D();
    } else {
      const cv = document.getElementById(cfg.cvId);
      if (!cv) return;
      const parent = cv.parentElement || cv.parentNode || cv;
      const W = Math.max(320, Math.round((parent && parent.clientWidth) || cv.clientWidth || 800));
      const H = Math.max(260, Math.round((parent && parent.clientHeight) || cv.clientHeight || 500));
      const dpr = Math.min(2, window.devicePixelRatio || 1);

      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
        cv.width = Math.round(W * dpr);
        cv.height = Math.round(H * dpr);
        cv.style.height = H + 'px';
      }

      cfg.cam.cy += (cfg.cam.tcy - cfg.cam.cy) * 0.18;
      cfg.cam.span += (cfg.cam.tspan - cfg.cam.span) * 0.18;

      const ctx = cv.getContext ? cv.getContext('2d') : null;
      if (ctx) {
        cfg.draw3D(ctx, W, H, dpr, performance.now() / 1000, cfg.cam);
      }
    }

    // Update live popup value if open
    updateDetailPopup();
  }

  // Free Advanced stays 3D; Free Basic may use the schematic detail.
  function syncFreePlay3D() {
    const isFreeAdvanced = false;
    Object.keys(viewConfigs).forEach(k => {
      const cfg = viewConfigs[k];
      const btnSchem = cfg.btnSchem ? document.getElementById(cfg.btnSchem) : null;
      const cv = cfg.cvId ? document.getElementById(cfg.cvId) : null;
      const svgEl = cfg.svgId ? document.getElementById(cfg.svgId) : null;
      if (btnSchem) btnSchem.hidden = isFreeAdvanced;
      if (isFreeAdvanced && cfg.cam.isSchem) {
        cfg.cam.isSchem = false;
        if (btnSchem) {
          btnSchem.setAttribute('aria-pressed', 'false');
          btnSchem.textContent = 'Schematic';
        }
        if (cv) cv.style.display = 'block';
        if (svgEl) svgEl.style.display = 'none';
      }
    });
  }

  // Update interactive room action button states
  function updateTelemetryBanner() {
    if (!S) return;
    syncFreePlay3D();

    const rActBtn = document.getElementById('rAct');
    if (rActBtn) {
      const isScram = !!S.scram;
      rActBtn.setAttribute('aria-pressed', isScram ? 'true' : 'false');
      rActBtn.textContent = isScram ? 'SCRAMMED (Reset)' : 'Trip Core (SCRAM)';
    }

    const tActBtn = document.getElementById('tAct');
    if (tActBtn) {
      const isOnline = S.turbOn && S.turbTrip <= 0;
      tActBtn.setAttribute('aria-pressed', isOnline ? 'true' : 'false');
      tActBtn.textContent = isOnline ? 'Turbine Online' : 'Turbine Tripped';
    }

    const cActBtn = document.getElementById('cAct');
    if (cActBtn) {
      const isCw = S.sea && ((S.ctl && S.ctl.cw > 0) || false);
      cActBtn.setAttribute('aria-pressed', isCw ? 'true' : 'false');
      cActBtn.textContent = isCw ? 'CW Pumps: Running' : 'CW Pumps: Stopped';
    }

    const iActBtn = document.getElementById('iAct');
    if (iActBtn) {
      const isOpen = !!(S.icOpen || (S.qic && S.qic > 0));
      iActBtn.setAttribute('aria-pressed', isOpen ? 'true' : 'false');
      iActBtn.textContent = isOpen ? 'IC Active (Flow On)' : 'IC Standby (Flow Off)';
    }
  }

  // Animation & update loop
  function loop() {
    checkState();
    if (S) {
      updateTelemetryBanner();
      drawView(currentPart);
    }
    requestAnimationFrame(loop);
  }

  // Startup
  Object.keys(viewConfigs).forEach(k => {
    initCards(viewConfigs[k]);
    initCanvas(viewConfigs[k]);
  });
  switchPart(currentPart);
  if (requestedView === 'schematic') {
    showSchematicForCurrentPart();
  } else if (requestedView === 'cutaway') {
    lockDetailMode('cutaway');
  }
  requestAnimationFrame(loop);
})();
