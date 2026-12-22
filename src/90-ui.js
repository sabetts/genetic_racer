(function (Racer) {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const headless = params.get('mode') === 'headless';
  const showUi = params.get('ui') === '1';
  if (headless) document.body.classList.add('headless');
  if (showUi) document.body.classList.add('show-ui');

  const COMPACT_QUERY = '(max-width: 860px), (pointer: coarse) and (max-width: 1366px)';
  const compactQuery = window.matchMedia(COMPACT_QUERY);
  const isCompact = () => compactQuery.matches;
  const root = document.documentElement;

  const config = Racer.config;
  const canvas = document.getElementById('stage');
  const controls = document.getElementById('controls');
  const spark = document.getElementById('spark');
  const brainCanvas = document.getElementById('brainCanvas');
  const minimapCanvas = document.getElementById('minimap');
  const initialTrackDef =
    Racer.getTrackDef(params.get('track')) ||
    Racer.getTrackDef(config.track.defaultId) ||
    Racer.trackDefs[0];
  const initialCamera =
    params.get('camera') === 'fit' || params.get('camera') === 'follow'
      ? params.get('camera')
      : initialTrackDef.camera;
  const renderer = Racer.createRenderer(canvas, config);
  const brainView = Racer.createNetView(brainCanvas, config);
  const minimap = Racer.createMinimap(minimapCanvas, config);
  const track = Racer.buildTrack(initialTrackDef);
  const harness = Racer.createHarness({
    config,
    track,
    renderer,
    cameraMode: initialCamera
  });

  Racer.track = track;
  Racer.renderer = renderer;
  Racer.brainView = brainView;
  Racer.minimap = minimap;
  Racer.harness = harness;

  const el = (id) => document.getElementById(id);
  const ui = {
    gen: el('hudGen'),
    alive: el('hudAlive'),
    best: el('hudBest'),
    ever: el('hudEver'),
    time: el('hudTime'),
    pause: el('btnPause'),
    speed: el('btnSpeed'),
    camera: el('btnCamera'),
    runTime: el('selTime'),
    lapWrap: el('lapWrap'),
    lapLimit: el('lapLimit'),
    restart: el('btnRestart'),
    save: el('btnSave'),
    restore: el('btnRestore'),
    popStatus: el('popStatus'),
    track: el('selTrack'),
    brain: el('btnBrain'),
    brainClose: el('btnBrainClose'),
    brainCar: el('brainCar'),
    brainMeta: el('brainMeta'),
    brainAuto: el('btnBrainAuto'),
    brainLegendLeft: el('brainLegendLeft'),
    brainLegendRight: el('brainLegendRight'),
    map: el('btnMap'),
    mapClose: el('btnMapClose'),
    mapCars: el('mapCars'),
    more: el('btnMore'),
    runClose: el('btnRunClose'),
    backdrop: el('sheetBackdrop')
  };

  const speeds = [1, 2, 4, 8, 16];
  const POP_STORAGE_KEY = 'racer.population.v1';
  let speedIndex = 0;
  let paused = headless;
  let restartSeed = config.seed;
  let lastTime = performance.now();
  let lastDom = 0;
  let accumulator = 0;
  let sparkKey = '';
  let brainOpen = params.get('brain') === '1';
  let mapOpen = !isCompact();
  let moreOpen = false;
  let lastBrainMetaKey = '';
  let popStatusTimer = 0;
  let syncedViewportHeight = 0;
  let syncedViewportTop = 0;
  let viewportSyncFrame = 0;

  function fmtDistance(px) {
    return `${Math.round(px)} px`;
  }

  function updateDom() {
    const st = harness.state;
    const evolver = harness.evolver;
    const ever = evolver ? evolver.bestEverFitness : 0;
    ui.gen.textContent = st.mode === 'evolve' ? String(st.gen + 1) : '—';
    ui.alive.textContent = String(st.alive) + ' / ' + config.ga.population;
    ui.best.textContent =
      fmtDistance(st.bestFitness) + (st.bestLaps ? `  (${st.bestLaps} lap${st.bestLaps === 1 ? '' : 's'})` : '');
    ui.ever.textContent =
      isFinite(ever) && ever > 0
        ? `${fmtDistance(ever)}  (g${(evolver.bestEverGeneration ?? 0) + 1})`
        : '—';
    ui.time.textContent = st.simTime.toFixed(1) + ' s';
    ui.pause.textContent = paused ? 'Resume' : 'Pause';
    ui.speed.textContent = `${speeds[speedIndex]}×`;
    const follow = st.cameraMode === 'follow';
    ui.camera.textContent = follow ? 'Follow' : 'Fit';
    ui.camera.classList.toggle('active', follow);
    drawSpark();
  }

  function drawSpark() {
    if (!spark) return;
    const ctx = spark.getContext('2d');
    const w = spark.width;
    const h = spark.height;
    const evolver = harness.evolver;
    const history = evolver ? evolver.history : [];
    const key = history.length + ':' + (history.length ? Math.round(history[history.length - 1].bestFitness) : 0);
    if (key === sparkKey) return;
    sparkKey = key;

    ctx.clearRect(0, 0, w, h);
    if (history.length < 2) {
      ctx.fillStyle = 'rgba(143, 161, 179, 0.55)';
      ctx.font = '11px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('fitness per generation', 2, h / 2);
      return;
    }

    let max = 1;
    for (const hrow of history) {
      max = Math.max(max, hrow.bestFitness, hrow.meanFitness);
    }
    const xAt = (i) => (i / (history.length - 1)) * (w - 4) + 2;
    const yAt = (v) => h - 3 - (v / max) * (h - 8);

    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(86, 214, 168, 0.55)';
    ctx.beginPath();
    history.forEach((row, i) => {
      const x = xAt(i);
      const y = yAt(row.meanFitness);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    ctx.lineWidth = 1.75;
    ctx.strokeStyle = '#ffd34d';
    ctx.beginPath();
    history.forEach((row, i) => {
      const x = xAt(i);
      const y = yAt(row.bestFitness);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    const last = history[history.length - 1];
    ctx.fillStyle = '#ffd34d';
    ctx.beginPath();
    ctx.arc(xAt(history.length - 1), yAt(last.bestFitness), 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  function setPaused(value) {
    paused = !!value;
    lastTime = performance.now();
    accumulator = 0;
    updateDom();
  }

  function drawBrain(force) {
    if (!brainOpen) return;
    const brain = harness.getLeaderBrain();
    if (force) brainView.resize();
    brainView.draw(brain, force);

    const key = brain
      ? `${brain.generation}:${brain.index}:${brain.decisionStep}:${brain.stale ? 1 : 0}`
      : 'none';
    if (!force && key === lastBrainMetaKey) return;
    lastBrainMetaKey = key;

    if (!brain) {
      ui.brainCar.textContent = '—';
      ui.brainMeta.textContent = 'waiting for a leader';
      return;
    }

    ui.brainCar.textContent = `car ${String(brain.index).padStart(2, '0')}`;
    const laps = `${brain.laps} lap${brain.laps === 1 ? '' : 's'}`;
    const stateLabel = !brain.alive ? ' · crashed' : brain.stale ? ' · final' : '';
    ui.brainMeta.textContent =
      `G${brain.generation + 1} · ${brain.time.toFixed(1)}s · ${laps} · ` +
      `${Math.round(brain.progress)}px · ${Math.round(brain.speed)}px/s${stateLabel}`;
  }

  function closeCompactPeers(keep) {
    if (!isCompact()) return;
    if (keep !== 'more') moreOpen = false;
    if (keep !== 'brain') brainOpen = false;
    if (keep !== 'map') mapOpen = false;
  }

  function syncSheetUi() {
    document.body.classList.toggle('more-open', moreOpen);
    document.body.classList.toggle('brain-open', brainOpen);
    document.body.classList.toggle('map-open', mapOpen);
    document.body.classList.toggle(
      'sheet-open',
      isCompact() && (moreOpen || brainOpen || mapOpen)
    );
    ui.more.classList.toggle('active', moreOpen);
    ui.more.setAttribute('aria-expanded', String(moreOpen));
    ui.map.classList.toggle('active', mapOpen);
    ui.map.setAttribute('aria-expanded', String(mapOpen));
    ui.brain.classList.toggle('active', brainOpen);
    ui.brain.setAttribute('aria-expanded', String(brainOpen));
  }

  function setBrainOpen(value) {
    const next = !!value;
    if (next) closeCompactPeers('brain');
    brainOpen = next;
    syncSheetUi();
    lastBrainMetaKey = '';
    if (brainOpen) {
      brainView.resize();
      drawBrain(true);
    }
  }

  function setMoreOpen(value) {
    const next = !!value;
    if (next) closeCompactPeers('more');
    moreOpen = next;
    syncSheetUi();
  }

  function closeCompactSheets(focusToggle) {
    if (!isCompact()) return;
    const toggle = moreOpen ? ui.more : brainOpen ? ui.brain : mapOpen ? ui.map : null;
    moreOpen = false;
    brainOpen = false;
    mapOpen = false;
    syncSheetUi();
    if (focusToggle && toggle) toggle.focus();
  }

  function syncAutoUi() {
    const auto = brainView.auto;
    ui.brainAuto.textContent = auto ? 'AUTO' : 'FIXED';
    ui.brainAuto.classList.toggle('active', auto);
    ui.brainLegendLeft.textContent = auto
      ? 'node = activation · auto-gain'
      : 'node = activation · fixed scale';
    ui.brainLegendRight.textContent = auto
      ? 'edge = weight · color = live signal'
      : 'edge = weight · static';
  }

  function toggleAuto() {
    brainView.setAuto(!brainView.auto);
    syncAutoUi();
    lastBrainMetaKey = '';
    drawBrain(true);
  }

  function updateTrackUi() {
    const current = harness.track;
    ui.track.value = current.id;
    const follow = harness.state.cameraMode === 'follow';
    ui.camera.textContent = follow ? 'Follow' : 'Fit';
    ui.camera.classList.toggle('active', follow);
  }

  function drawMap() {
    if (!mapOpen) return;
    const st = harness.state;
    minimap.draw({
      track: harness.track,
      cars: st.cars,
      leaderIndex: st.leaderIndex,
      bestIndex: st.bestIndex,
      camera: renderer.camera
    });
    ui.mapCars.textContent = `${minimap.stats.cars} cars`;
  }

  function setMapOpen(value) {
    const next = !!value;
    if (next) closeCompactPeers('map');
    mapOpen = next;
    syncSheetUi();
    if (mapOpen) drawMap();
  }

  function applyTrack(id) {
    if (!id || id === harness.track.id) return;
    harness.setTrackById(id, { seed: restartSeed });
    Racer.track = harness.track;
    sparkKey = '';
    lastBrainMetaKey = '';
    buildTimeOptions();
    updateTrackUi();
    refreshView();
  }

  function toggleCamera() {
    harness.setCameraMode(harness.state.cameraMode === 'follow' ? 'fit' : 'follow');
    updateTrackUi();
  }

  function cycleSpeed(direction) {
    speedIndex = (speedIndex + (direction < 0 ? speeds.length - 1 : 1)) % speeds.length;
    updateDom();
  }

  function restart() {
    restartSeed = (Math.imul(restartSeed, 1664525) + 1013904223) >>> 0;
    harness.resetEvolution(restartSeed);
    sparkKey = '';
    lastBrainMetaKey = '';
    setPaused(false);
  }

  function setPopStatus(text, isError) {
    if (!ui.popStatus) return;
    window.clearTimeout(popStatusTimer);
    if (!text) {
      ui.popStatus.classList.remove('show');
      ui.popStatus.textContent = '';
      return;
    }
    ui.popStatus.textContent = text;
    ui.popStatus.classList.toggle('is-error', !!isError);
    void ui.popStatus.offsetWidth;
    ui.popStatus.classList.add('show');
    popStatusTimer = window.setTimeout(
      () => {
        ui.popStatus.classList.remove('show');
        popStatusTimer = window.setTimeout(() => {
          ui.popStatus.textContent = '';
        }, 260);
      },
      isError ? 4000 : 2600
    );
  }

  function readStoredPopulation() {
    try {
      const raw = window.localStorage.getItem(POP_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      return null;
    }
  }

  function writeStoredPopulation(payload) {
    try {
      window.localStorage.setItem(POP_STORAGE_KEY, JSON.stringify(payload));
      return true;
    } catch (error) {
      return false;
    }
  }

  function setLapControlVisibility() {
    const unlimited = ui.runTime.value === 'unlimited';
    ui.lapWrap.classList.toggle('active', unlimited);
    ui.lapLimit.disabled = !unlimited;
  }

  function buildTimeOptions() {
    const defaultSeconds = harness.track.maxSeconds || config.sim.maxSeconds;
    const values = new Set(config.sim.runDurations);
    values.add(defaultSeconds);
    const ordered = Array.from(values).sort((a, b) => a - b);
    ui.runTime.textContent = '';
    for (const seconds of ordered) {
      const node = document.createElement('option');
      node.value = seconds === defaultSeconds ? 'default' : String(seconds);
      node.textContent = `${seconds}s`;
      ui.runTime.appendChild(node);
    }
    const unlimitedOption = document.createElement('option');
    unlimitedOption.value = 'unlimited';
    unlimitedOption.textContent = '\u221e';
    unlimitedOption.title = 'Unlimited (end at lap limit)';
    ui.runTime.appendChild(unlimitedOption);
    ui.runTime.value = 'default';
    setLapControlVisibility();
    harness.setTimeLimit(undefined);
  }

  function applyTimeSetting(value) {
    let limit;
    if (value === 'default') limit = undefined;
    else if (value === 'unlimited') limit = null;
    else limit = Number(value);
    harness.setTimeLimit(limit);
    setLapControlVisibility();
  }

  function applyLapSetting(value) {
    const laps = Math.max(1, Math.min(99, Math.floor(Number(value) || 2)));
    ui.lapLimit.value = String(laps);
    harness.setLapLimit(laps);
  }

  function populationLabel(payload) {
    const track = (payload && (payload.trackName || payload.trackId)) || 'saved';
    const gen = payload && payload.generation != null ? payload.generation + 1 : '?';
    return `${track} g${gen}`;
  }

  function savePopulation() {
    const payload = harness.exportPopulation();
    if (!payload) {
      setPopStatus('No population to save', true);
      return;
    }
    const saved = writeStoredPopulation(payload);
    setPopStatus(
      saved
        ? `Saved ${payload.population.length} · ${populationLabel(payload)}`
        : 'Save failed (storage unavailable)',
      !saved
    );
  }

  function restorePopulation() {
    const payload = readStoredPopulation();
    if (!payload) {
      setPopStatus('No saved population', true);
      return;
    }
    try {
      const info = harness.importPopulation(payload);
      sparkKey = '';
      lastBrainMetaKey = '';
      setPopStatus(`Restored ${info.count} · ${populationLabel(payload)}`);
      updateTrackUi();
      refreshView();
      setPaused(false);
    } catch (error) {
      setPopStatus(`Restore failed: ${error.message}`, true);
    }
  }

  ui.pause.addEventListener('click', () => setPaused(!paused));
  ui.speed.addEventListener('click', () => cycleSpeed(1));
  ui.restart.addEventListener('click', restart);
  ui.save.addEventListener('click', savePopulation);
  ui.restore.addEventListener('click', restorePopulation);
  ui.brain.addEventListener('click', () => setBrainOpen(!brainOpen));
  ui.brainClose.addEventListener('click', () => {
    setBrainOpen(false);
    ui.brain.focus();
  });
  ui.brainAuto.addEventListener('click', toggleAuto);
  ui.map.addEventListener('click', () => setMapOpen(!mapOpen));
  ui.mapClose.addEventListener('click', () => {
    setMapOpen(false);
    ui.map.focus();
  });
  ui.more.addEventListener('click', () => setMoreOpen(!moreOpen));
  ui.runClose.addEventListener('click', () => {
    setMoreOpen(false);
    ui.more.focus();
  });
  ui.backdrop.addEventListener('click', () => closeCompactSheets(true));
  ui.camera.addEventListener('click', toggleCamera);
  ui.runTime.addEventListener('change', (e) => applyTimeSetting(e.target.value));
  ui.lapLimit.addEventListener('change', (e) => applyLapSetting(e.target.value));
  ui.track.addEventListener('change', (e) => applyTrack(e.target.value));

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isCompact() && (moreOpen || brainOpen || mapOpen)) {
      event.preventDefault();
      closeCompactSheets(true);
      return;
    }
    if (event.target && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
    const key = event.key;
    if (event.code === 'Space') {
      event.preventDefault();
      setPaused(!paused);
    } else if (key === '+' || key === '=') {
      cycleSpeed(1);
    } else if (key === '-') {
      cycleSpeed(-1);
    } else if (key === 'r' || key === 'R') {
      restart();
    } else if (key === 'c' || key === 'C') {
      toggleCamera();
    } else if (key === 'm' || key === 'M') {
      setMapOpen(!mapOpen);
    } else if (key === 'n' || key === 'N') {
      setBrainOpen(!brainOpen);
    } else if (key === 'a' || key === 'A') {
      toggleAuto();
    }
  });

  function frame(now) {
    const elapsed = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;

    let simSteps = 0;
    if (!paused) {
      accumulator += elapsed * speeds[speedIndex];
      const budget = Math.ceil(speeds[speedIndex] * 3) + 8;
      while (accumulator >= config.sim.dt && simSteps < budget) {
        harness.tick(1);
        accumulator -= config.sim.dt;
        simSteps++;
      }
      if (accumulator > config.sim.dt * 4) accumulator = config.sim.dt * 4;
    }

    harness.render({ dtSim: simSteps * config.sim.dt, dtReal: elapsed });
    drawBrain();
    drawMap();
    if (now - lastDom > 100) {
      lastDom = now;
      updateDom();
    }
    requestAnimationFrame(frame);
  }

  function refreshView() {
    harness.render({ snapCamera: true });
    drawBrain(true);
    drawMap();
    updateDom();
  }

  Racer.refreshView = refreshView;

  function syncViewportMetrics() {
    const viewport = window.visualViewport;
    const height = Math.max(
      1,
      viewport && viewport.height > 0 ? viewport.height : window.innerHeight
    );
    const top = Math.max(0, viewport && viewport.offsetTop ? viewport.offsetTop : 0);
    if (
      Math.abs(height - syncedViewportHeight) < 0.1 &&
      Math.abs(top - syncedViewportTop) < 0.1
    ) {
      return false;
    }
    syncedViewportHeight = height;
    syncedViewportTop = top;
    root.style.setProperty('--app-height', `${height}px`);
    root.style.setProperty('--app-top', `${top}px`);
    return true;
  }

  function refreshViewportMetrics() {
    syncViewportMetrics();
    syncDockMetrics();
    renderer.resize();
    if (headless && Racer.ready) refreshView();
  }

  function scheduleViewportSync() {
    if (viewportSyncFrame) return;
    viewportSyncFrame = window.requestAnimationFrame(() => {
      viewportSyncFrame = 0;
      refreshViewportMetrics();
    });
  }

  function syncDockMetrics() {
    const height = Math.ceil(controls.getBoundingClientRect().height);
    root.style.setProperty('--mobile-dock-height', `${height}px`);
  }

  function handleStageResize() {
    renderer.resize();
    brainView.resize();
    if (mapOpen) drawMap();
    if (headless && Racer.ready) refreshView();
  }

  function onLayoutModeChange() {
    moreOpen = false;
    brainOpen = false;
    mapOpen = !isCompact();
    syncSheetUi();
    lastBrainMetaKey = '';
    syncDockMetrics();
    renderer.resize();
    if (Racer.ready) refreshView();
  }

  if (window.ResizeObserver) {
    new ResizeObserver(handleStageResize).observe(canvas);
    new ResizeObserver(syncDockMetrics).observe(controls);
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', scheduleViewportSync);
    window.visualViewport.addEventListener('scroll', scheduleViewportSync);
  }
  window.addEventListener('resize', scheduleViewportSync);
  window.addEventListener('orientationchange', scheduleViewportSync);
  if (compactQuery.addEventListener) compactQuery.addEventListener('change', onLayoutModeChange);
  else if (compactQuery.addListener) compactQuery.addListener(onLayoutModeChange);

  const trackOptions = harness.getTracks();
  for (const option of trackOptions) {
    const node = document.createElement('option');
    node.value = option.id;
    node.textContent = option.name;
    ui.track.appendChild(node);
  }

  buildTimeOptions();
  applyLapSetting(ui.lapLimit.value);
  harness.resetEvolution(config.seed);
  syncViewportMetrics();
  renderer.resize();
  document.body.classList.add('ready');
  setBrainOpen(brainOpen);
  setMapOpen(mapOpen);
  syncDockMetrics();
  syncAutoUi();
  updateTrackUi();
  refreshView();
  Racer.ready = true;

  if (!headless) {
    requestAnimationFrame(frame);
  }
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
