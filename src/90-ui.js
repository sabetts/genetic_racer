(function (Racer) {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const headless = params.get('mode') === 'headless';
  const showUi = params.get('ui') === '1';
  if (headless) document.body.classList.add('headless');
  if (showUi) document.body.classList.add('show-ui');

  const config = Racer.config;
  const canvas = document.getElementById('stage');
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
    popSave: el('btnPopSave'),
    popExport: el('btnPopExport'),
    popImport: el('btnPopImport'),
    popClear: el('btnPopClear'),
    popFile: el('popFile'),
    popStatus: el('popStatus'),
    track: el('selTrack'),
    brain: el('btnBrain'),
    brainCar: el('brainCar'),
    brainMeta: el('brainMeta'),
    brainAuto: el('btnBrainAuto'),
    brainLegendLeft: el('brainLegendLeft'),
    brainLegendRight: el('brainLegendRight'),
    mapName: el('mapName'),
    mapMode: el('mapMode'),
    mapCars: el('mapCars'),
    onlyBest: el('chkBest')
  };

  const speeds = [1, 2, 4, 8, 16];
  const POP_STORAGE_KEY = 'racer.population.v1';
  const TIME_STORAGE_KEY = 'racer.timeLimit.v1';
  const LAP_STORAGE_KEY = 'racer.lapLimit.v1';
  const TIME_VALUES = ['default', '10', '20', '30', '45', '60', '90', '120', 'unlimited'];
  let speedIndex = 0;
  let paused = headless;
  let restartSeed = config.seed;
  let lastTime = performance.now();
  let lastDom = 0;
  let accumulator = 0;
  let sparkKey = '';
  let brainOpen = headless ? params.get('brain') === '1' || (showUi && params.get('brain') !== '0') : true;
  let mapOpen = true;
  let lastBrainMetaKey = '';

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
    ui.mapMode.textContent = follow ? 'FOLLOW' : 'FIT';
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

  function setBrainOpen(value) {
    brainOpen = !!value;
    document.body.classList.toggle('brain-open', brainOpen);
    ui.brain.classList.toggle('active', brainOpen);
    lastBrainMetaKey = '';
    if (brainOpen) {
      brainView.resize();
      drawBrain(true);
    }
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
    ui.mapName.textContent = current.name;
    const follow = harness.state.cameraMode === 'follow';
    ui.camera.textContent = follow ? 'Follow' : 'Fit';
    ui.camera.classList.toggle('active', follow);
  }

  function drawMap(force) {
    if (!mapOpen) return;
    const st = harness.state;
    minimap.draw({
      track: harness.track,
      cars: st.cars,
      leaderIndex: st.leaderIndex,
      bestIndex: st.bestIndex,
      camera: renderer.camera
    });
    ui.mapMode.textContent = st.cameraMode === 'follow' ? 'FOLLOW' : 'FIT';
    ui.mapCars.textContent = `${minimap.stats.cars} cars`;
    if (force) ui.mapName.textContent = harness.track.name;
  }

  function setMapOpen(value) {
    mapOpen = !!value;
    document.body.classList.toggle('map-open', mapOpen);
    if (mapOpen) drawMap(true);
  }

  function applyTrack(id) {
    if (!id || id === harness.track.id) return;
    harness.setTrackById(id, { seed: restartSeed });
    Racer.track = harness.track;
    sparkKey = '';
    lastBrainMetaKey = '';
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

  function saveBest() {
    const genome = harness.getBestGenome();
    if (!genome) return;
    const evolver = harness.evolver;
    const payload = {
      version: 1,
      seed: restartSeed,
      generation: evolver && evolver.bestEverGeneration >= 0 ? evolver.bestEverGeneration : harness.state.gen,
      trackId: harness.track.id,
      sizes: Racer.nn.layerSizes(config),
      sensors: config.sensors,
      genome
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'racer-best-brain.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function setPopStatus(text) {
    if (ui.popStatus) ui.popStatus.textContent = text || '';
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

  function removeStoredPopulation() {
    try {
      window.localStorage.removeItem(POP_STORAGE_KEY);
    } catch (error) {
      /* storage unavailable */
    }
  }

  function readSetting(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (error) {
      return null;
    }
  }

  function writeSetting(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (error) {
      /* storage unavailable */
    }
  }

  function setLapControlVisibility() {
    const unlimited = ui.runTime.value === 'unlimited';
    ui.lapWrap.classList.toggle('active', unlimited);
    ui.lapLimit.disabled = !unlimited;
  }

  function applyTimeSetting(value, persist) {
    let limit;
    if (value === 'default') limit = undefined;
    else if (value === 'unlimited') limit = null;
    else limit = Number(value);
    harness.setTimeLimit(limit);
    setLapControlVisibility();
    if (persist !== false) writeSetting(TIME_STORAGE_KEY, value);
  }

  function applyLapSetting(value, persist) {
    const laps = Math.max(1, Math.min(99, Math.floor(Number(value) || 2)));
    ui.lapLimit.value = String(laps);
    harness.setLapLimit(laps);
    if (persist !== false) writeSetting(LAP_STORAGE_KEY, String(laps));
  }

  function restoreRunSettings() {
    const storedTime = readSetting(TIME_STORAGE_KEY);
    ui.runTime.value = TIME_VALUES.includes(storedTime) ? storedTime : 'default';
    const storedLaps = Math.floor(Number(readSetting(LAP_STORAGE_KEY)));
    ui.lapLimit.value = String(storedLaps >= 1 ? Math.min(99, storedLaps) : 2);
    applyTimeSetting(ui.runTime.value, false);
    applyLapSetting(ui.lapLimit.value, false);
  }

  function populationLabel(payload) {
    const track = (payload && (payload.trackName || payload.trackId)) || 'saved';
    const gen = payload && payload.generation != null ? payload.generation + 1 : '?';
    return `${track} g${gen}`;
  }

  function downloadJson(payload, filename) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function savePopulation() {
    const payload = harness.exportPopulation();
    if (!payload) {
      setPopStatus('No population to save');
      return;
    }
    harness.importPopulation(payload, { reset: false });
    const saved = writeStoredPopulation(payload);
    setPopStatus(
      saved
        ? `Saved ${payload.population.length} · ${populationLabel(payload)}`
        : 'Save failed (storage unavailable)'
    );
  }

  function exportPopulationFile() {
    const payload = harness.exportPopulation();
    if (!payload) {
      setPopStatus('No population to export');
      return;
    }
    const gen = payload.generation != null ? payload.generation + 1 : 0;
    downloadJson(payload, `racer-population-${payload.trackId}-g${gen}.json`);
    setPopStatus(`Exported ${payload.population.length} genomes`);
  }

  function importPopulationFile(file) {
    file
      .text()
      .then((text) => {
        let payload;
        try {
          payload = JSON.parse(text);
        } catch (error) {
          throw new Error('File is not valid JSON');
        }
        const info = harness.importPopulation(payload);
        writeStoredPopulation(payload);
        sparkKey = '';
        lastBrainMetaKey = '';
        setPopStatus(`Loaded ${info.count} · ${populationLabel(payload)}`);
        updateTrackUi();
        refreshView();
        setPaused(false);
      })
      .catch((error) => setPopStatus(`Load failed: ${error.message}`));
  }

  function clearSavedPopulation() {
    removeStoredPopulation();
    harness.clearPopulation();
    sparkKey = '';
    lastBrainMetaKey = '';
    setPopStatus('Random population');
    updateTrackUi();
    refreshView();
    setPaused(false);
  }

  function setOnlyBest(value) {
    ui.onlyBest.checked = value;
    harness.setOnlyBest(value);
  }

  ui.pause.addEventListener('click', () => setPaused(!paused));
  ui.speed.addEventListener('click', () => cycleSpeed(1));
  ui.restart.addEventListener('click', restart);
  ui.save.addEventListener('click', saveBest);
  ui.popSave.addEventListener('click', savePopulation);
  ui.popExport.addEventListener('click', exportPopulationFile);
  ui.popImport.addEventListener('click', () => ui.popFile.click());
  ui.popFile.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) importPopulationFile(file);
    e.target.value = '';
  });
  ui.popClear.addEventListener('click', clearSavedPopulation);
  ui.brain.addEventListener('click', () => setBrainOpen(!brainOpen));
  ui.brainAuto.addEventListener('click', toggleAuto);
  ui.camera.addEventListener('click', toggleCamera);
  ui.runTime.addEventListener('change', (e) => applyTimeSetting(e.target.value, true));
  ui.lapLimit.addEventListener('change', (e) => applyLapSetting(e.target.value, true));
  ui.track.addEventListener('change', (e) => applyTrack(e.target.value));
  ui.onlyBest.addEventListener('change', (e) => setOnlyBest(e.target.checked));

  window.addEventListener('keydown', (event) => {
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
    } else if (key === 'b' || key === 'B') {
      setOnlyBest(!ui.onlyBest.checked);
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
    drawMap(true);
    updateDom();
  }

  Racer.refreshView = refreshView;

  const trackOptions = harness.getTracks();
  for (const option of trackOptions) {
    const node = document.createElement('option');
    node.value = option.id;
    node.textContent = option.name;
    ui.track.appendChild(node);
  }

  restoreRunSettings();
  let restoredPopulation = false;
  const storedPopulation = readStoredPopulation();
  if (storedPopulation) {
    try {
      const info = harness.importPopulation(storedPopulation);
      restoredPopulation = true;
      setPopStatus(`Restored ${info.count} · ${populationLabel(storedPopulation)}`);
    } catch (error) {
      setPopStatus('Saved population ignored');
    }
  }
  if (!restoredPopulation) harness.resetEvolution(config.seed);
  document.body.classList.add('ready');
  setBrainOpen(brainOpen);
  setMapOpen(mapOpen);
  syncAutoUi();
  updateTrackUi();
  refreshView();
  Racer.ready = true;

  if (!headless) {
    requestAnimationFrame(frame);
  }
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
