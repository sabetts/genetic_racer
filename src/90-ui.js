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
    brainCar: el('brainCar'),
    brainMeta: el('brainMeta'),
    brainAuto: el('btnBrainAuto'),
    brainLegendLeft: el('brainLegendLeft'),
    brainLegendRight: el('brainLegendRight'),
    map: el('btnMap'),
    mapPanel: el('mapPanel'),
    mapCars: el('mapCars'),
    more: el('btnMore'),
    backdrop: el('sheetBackdrop'),
    tune: el('btnTune'),
    tuneRandom: el('btnTuneRandom'),
    tuneReset: el('btnTuneReset'),
    tuneBody: el('tuneBody')
  };

  const speeds = [1, 2, 4, 8, 16];
  const FOLLOW_ZOOM_PRESETS = [1, 2, 3];
  const POP_STORAGE_KEY = 'racer.population.v1';
  let speedIndex = 0;
  let paused = headless;
  let restartSeed = config.seed;
  let lastTime = performance.now();
  let lastDom = 0;
  let accumulator = 0;
  let sparkKey = '';
  let brainOpen = params.get('brain') === '1';
  let tuneOpen = false;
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
    ui.camera.textContent = follow
      ? formatFollowZoom(st.cameraZoom || 1, isCompact())
      : 'Fit';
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
    if (keep !== 'tune') tuneOpen = false;
  }

  function syncSheetUi() {
    document.body.classList.toggle('more-open', moreOpen);
    document.body.classList.toggle('brain-open', brainOpen);
    document.body.classList.toggle('map-open', mapOpen);
    document.body.classList.toggle('tune-open', tuneOpen);
    document.body.classList.toggle(
      'sheet-open',
      isCompact() && (moreOpen || brainOpen || mapOpen || tuneOpen)
    );
    ui.more.classList.toggle('active', moreOpen);
    ui.more.setAttribute('aria-expanded', String(moreOpen));
    ui.map.classList.toggle('active', mapOpen);
    ui.map.setAttribute('aria-expanded', String(mapOpen));
    ui.brain.classList.toggle('active', brainOpen);
    ui.brain.setAttribute('aria-expanded', String(brainOpen));
    ui.tune.classList.toggle('active', tuneOpen);
    ui.tune.setAttribute('aria-expanded', String(tuneOpen));
  }

  function setBrainOpen(value) {
    const next = !!value;
    if (next) {
      closeCompactPeers('brain');
      if (tuneOpen) tuneOpen = false;
    }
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

  function setTuneOpen(value) {
    const next = !!value;
    if (next) {
      closeCompactPeers('tune');
      brainOpen = false;
    }
    tuneOpen = next;
    syncSheetUi();
    if (tuneOpen) syncTuneValues(harness.getTuning());
  }

  function closeCompactSheets(focusToggle) {
    if (!isCompact()) return;
    const toggle = moreOpen
      ? ui.more
      : brainOpen
        ? ui.brain
        : mapOpen
          ? ui.map
          : tuneOpen
            ? ui.tune
            : null;
    moreOpen = false;
    brainOpen = false;
    mapOpen = false;
    tuneOpen = false;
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

  function formatFollowZoom(zoom, compact) {
    const value = Number(zoom) || 1;
    const rounded = Math.round(value);
    const isOne = Math.abs(value - 1) < 0.05;
    if (compact) {
      if (isOne) return 'Follow';
      return Math.abs(value - rounded) < 0.05
        ? `${rounded}\u00d7`
        : `${value.toFixed(1)}\u00d7`;
    }
    if (isOne) return 'Follow';
    return Math.abs(value - rounded) < 0.05
      ? `Follow ${rounded}\u00d7`
      : `Follow ${value.toFixed(1)}\u00d7`;
  }

  function updateTrackUi() {
    const current = harness.track;
    ui.track.value = current.id;
    const follow = harness.state.cameraMode === 'follow';
    ui.camera.textContent = follow
      ? formatFollowZoom(harness.state.cameraZoom, isCompact())
      : 'Fit';
    ui.camera.classList.toggle('active', follow);
    ui.camera.title = follow ? 'Cycle follow zoom / fit view' : 'Switch to follow view';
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
    const follow = harness.state.cameraMode === 'follow';
    ui.mapCars.textContent = `${minimap.stats.cars} cars · tap map for ${
      follow ? 'fit' : 'follow'
    }`;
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

  function cycleCameraView() {
    if (harness.state.cameraMode !== 'follow') {
      harness.setCameraZoom(1);
      harness.setCameraMode('follow');
    } else {
      const next = FOLLOW_ZOOM_PRESETS.find(
        (level) => level > harness.state.cameraZoom + 0.01
      );
      if (next != null) harness.setCameraZoom(next);
      else harness.setCameraMode('fit');
    }
    updateTrackUi();
    drawMap();
  }

  function toggleCameraFitFollow() {
    harness.setCameraMode(harness.state.cameraMode === 'follow' ? 'fit' : 'follow');
    updateTrackUi();
    drawMap();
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

  const tuneControls = new Map();
  const tuneGroupOpen = { evolution: true, brain: true, inputs: true, sim: true };

  function tuneSection(key, title) {
    const details = document.createElement('details');
    details.className = 'tune-group';
    details.open = tuneGroupOpen[key] !== false;
    details.addEventListener('toggle', () => {
      tuneGroupOpen[key] = details.open;
    });
    const summary = document.createElement('summary');
    summary.textContent = title;
    details.appendChild(summary);
    const body = document.createElement('div');
    body.className = 'tune-group-body';
    details.appendChild(body);
    ui.tuneBody.appendChild(details);
    return body;
  }

  function tuneNote(parent, text) {
    const note = document.createElement('div');
    note.className = 'tune-note';
    note.textContent = text;
    parent.appendChild(note);
    return note;
  }

  function tuneRange(parent, opts) {
    const row = document.createElement('label');
    row.className = 'tune-row';
    const label = document.createElement('span');
    label.className = 'tune-label';
    label.textContent = opts.label;
    const input = document.createElement('input');
    input.type = 'range';
    input.id = opts.id;
    input.className = 'tune-range';
    input.min = String(opts.min);
    input.max = String(opts.max);
    input.step = String(opts.step);
    input.value = String(opts.value);
    const output = document.createElement('output');
    output.className = 'tune-value';
    output.htmlFor = opts.id;
    output.textContent = opts.format(opts.value);
    input.addEventListener('input', () => {
      const value = Number(input.value);
      output.textContent = opts.format(value);
      if (opts.onInput) opts.onInput(value);
    });
    input.addEventListener('change', () => {
      const value = Number(input.value);
      output.textContent = opts.format(value);
      if (opts.onChange) opts.onChange(value);
    });
    if (opts.tip) {
      row.title = opts.tip;
      input.title = opts.tip;
    }
    row.append(label, input, output);
    parent.appendChild(row);
    tuneControls.set(opts.id, { input, output, format: opts.format });
  }

  function tuneSelect(parent, opts) {
    const row = document.createElement('label');
    row.className = 'tune-row tune-row-select';
    const label = document.createElement('span');
    label.className = 'tune-label';
    label.textContent = opts.label;
    const select = document.createElement('select');
    select.id = opts.id;
    select.className = 'select tune-select';
    for (const option of opts.options) {
      const node = document.createElement('option');
      node.value = option.value;
      node.textContent = option.label;
      select.appendChild(node);
    }
    select.value = opts.value;
    select.addEventListener('change', () => opts.onChange(select.value));
    if (opts.tip) {
      row.title = opts.tip;
      select.title = opts.tip;
    }
    row.append(label, select);
    parent.appendChild(row);
    tuneControls.set(opts.id, { input: select, output: null, format: null });
  }

  function tuneToggle(parent, opts) {
    const label = document.createElement('label');
    label.className = 'tune-toggle';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = opts.id;
    input.checked = !!opts.checked;
    const text = document.createElement('span');
    text.textContent = opts.label;
    input.addEventListener('change', () => opts.onChange(input.checked));
    if (opts.tip) {
      label.title = opts.tip;
      input.title = opts.tip;
    }
    label.append(input, text);
    parent.appendChild(label);
    tuneControls.set(opts.id, { input, output: null, format: null });
  }

  function syncTuneControl(id, value) {
    const entry = tuneControls.get(id);
    if (!entry) return;
    if (entry.input.type === 'checkbox') {
      entry.input.checked = !!value;
    } else if (entry.input.tagName === 'SELECT') {
      entry.input.value = String(value);
    } else {
      entry.input.value = String(value);
      if (entry.output && entry.format) entry.output.textContent = entry.format(Number(value));
    }
  }

  const inputToggleWeights = { speed: 1, heading: 2, lateral: 1, steer: 1 };

  function syncTuneValues(tuning) {
    if (!tuning) return;
    syncTuneControl('tune-ga-population', tuning.ga.population);
    const elite = tuneControls.get('tune-ga-elite');
    if (elite) {
      elite.input.max = String(Math.min(Racer.tuning.ranges.elite[1], tuning.ga.population));
    }
    syncTuneControl('tune-ga-elite', tuning.ga.elite);
    syncTuneControl('tune-ga-tournament', tuning.ga.tournament);
    syncTuneControl('tune-ga-crossover', tuning.ga.crossover);
    const crossRate = tuneControls.get('tune-ga-crossoverRate');
    if (crossRate) crossRate.input.disabled = !tuning.ga.crossover;
    syncTuneControl('tune-ga-crossoverRate', tuning.ga.crossoverRate);
    syncTuneControl('tune-ga-mutationRate', tuning.ga.mutationRate);
    syncTuneControl('tune-ga-mutationSigma', tuning.ga.mutationSigma);
    syncTuneControl('tune-ga-resetRate', tuning.ga.resetRate);

    for (let i = 0; i < tuning.nn.hidden.length; i++) {
      syncTuneControl(`tune-nn-width-${i}`, tuning.nn.hidden[i]);
    }
    syncTuneControl('tune-nn-depth', tuning.nn.hidden.length);
    syncTuneControl('tune-nn-activation', tuning.nn.hiddenActivation);

    const inputs = tuning.nn.inputs;
    let enabledScalars = inputs.rays.filter(Boolean).length;
    for (const key of Object.keys(inputToggleWeights)) {
      if (inputs[key]) enabledScalars += inputToggleWeights[key];
    }
    for (let i = 0; i < inputs.rays.length; i++) {
      const entry = tuneControls.get(`tune-input-ray-${i}`);
      if (!entry) continue;
      entry.input.checked = inputs.rays[i];
      entry.input.disabled = inputs.rays[i] && enabledScalars - 1 <= 0;
    }
    for (const key of Object.keys(inputToggleWeights)) {
      const entry = tuneControls.get(`tune-input-${key}`);
      if (!entry) continue;
      entry.input.checked = inputs[key];
      entry.input.disabled = inputs[key] && enabledScalars - inputToggleWeights[key] <= 0;
    }
    syncTuneControl('tune-sensors-range', tuning.sensors.range);

    syncTuneControl('tune-sim-decision', tuning.sim.decisionEvery);
    syncTuneControl('tune-car-maxSpeed', tuning.car.maxSpeed);
    syncTuneControl('tune-car-accel', tuning.car.accel);
    syncTuneControl('tune-car-brake', tuning.car.brakeDecel);
    syncTuneControl(
      'tune-car-steer',
      Math.round((tuning.car.maxSteer * 180) / Math.PI)
    );
    syncTuneControl('tune-car-grip', tuning.car.surfaceGrip);
  }

  function applyTune(patch, options) {
    options = options || {};
    let result;
    try {
      result = harness.applyTuning(patch);
    } catch (error) {
      setPopStatus(error.message, true);
      syncTuneValues(harness.getTuning());
      return null;
    }
    if (result.restarted) {
      setPopStatus(options.restartMessage || 'Network shape changed — run restarted');
    } else if (options.message) {
      setPopStatus(options.message);
    }
    if (options.rebuild || result.restarted) buildTuneControls();
    else syncTuneValues(result.tuning);
    lastBrainMetaKey = '';
    drawBrain(true);
    updateDom();
    if (result.restarted && Racer.refreshView) Racer.refreshView();
    return result;
  }

  function buildTuneControls() {
    const tuning = harness.getTuning();
    const ranges = Racer.tuning.ranges;
    tuneControls.clear();
    ui.tuneBody.textContent = '';

    const evolution = tuneSection('evolution', 'EVOLUTION');
    tuneNote(evolution, 'Applies next breeding; population resizes the next generation.');
    tuneRange(evolution, {
      id: 'tune-ga-population',
      label: 'Population',
      tip: 'Number of cars evaluated each generation; resizing applies to the next generation',
      min: ranges.population[0],
      max: ranges.population[1],
      step: 1,
      value: tuning.ga.population,
      format: (value) => String(value),
      onInput: (value) => applyTune({ ga: { population: value } })
    });
    tuneRange(evolution, {
      id: 'tune-ga-elite',
      label: 'Elites',
      tip: 'Best cars copied unchanged into the next generation',
      min: ranges.elite[0],
      max: Math.min(ranges.elite[1], tuning.ga.population),
      step: 1,
      value: tuning.ga.elite,
      format: (value) => String(value),
      onInput: (value) => applyTune({ ga: { elite: value } })
    });
    tuneRange(evolution, {
      id: 'tune-ga-tournament',
      label: 'Tournament',
      tip: 'Candidates sampled per parent; higher values mean stronger selection pressure',
      min: ranges.tournament[0],
      max: ranges.tournament[1],
      step: 1,
      value: tuning.ga.tournament,
      format: (value) => String(value),
      onInput: (value) => applyTune({ ga: { tournament: value } })
    });
    tuneToggle(evolution, {
      id: 'tune-ga-crossover',
      label: 'Crossover enabled',
      tip: 'Mix genes from two parents when breeding instead of cloning one parent',
      checked: tuning.ga.crossover,
      onChange: (checked) => applyTune({ ga: { crossover: checked } })
    });
    tuneRange(evolution, {
      id: 'tune-ga-crossoverRate',
      label: 'Crossover rate',
      tip: 'Chance a child is produced by crossover instead of cloning one parent',
      min: ranges.crossoverRate[0],
      max: ranges.crossoverRate[1],
      step: 0.01,
      value: tuning.ga.crossoverRate,
      format: (value) => `${Math.round(value * 100)}%`,
      onInput: (value) => applyTune({ ga: { crossoverRate: value } })
    });
    tuneRange(evolution, {
      id: 'tune-ga-mutationRate',
      label: 'Mutation rate',
      tip: 'Chance each weight or bias is randomly nudged',
      min: ranges.mutationRate[0],
      max: ranges.mutationRate[1],
      step: 0.005,
      value: tuning.ga.mutationRate,
      format: (value) => `${(value * 100).toFixed(1).replace(/\.0$/, '')}%`,
      onInput: (value) => applyTune({ ga: { mutationRate: value } })
    });
    tuneRange(evolution, {
      id: 'tune-ga-mutationSigma',
      label: 'Mutation strength',
      tip: 'Size of the random change applied when a weight mutates',
      min: ranges.mutationSigma[0],
      max: ranges.mutationSigma[1],
      step: 0.005,
      value: tuning.ga.mutationSigma,
      format: (value) => value.toFixed(2),
      onInput: (value) => applyTune({ ga: { mutationSigma: value } })
    });
    tuneRange(evolution, {
      id: 'tune-ga-resetRate',
      label: 'Reset rate',
      tip: 'Chance each weight is replaced with a fresh random value',
      min: ranges.resetRate[0],
      max: ranges.resetRate[1],
      step: 0.0005,
      value: tuning.ga.resetRate,
      format: (value) => `${(value * 100).toFixed(2)}%`,
      onInput: (value) => applyTune({ ga: { resetRate: value } })
    });

    const brain = tuneSection('brain', 'BRAIN');
    tuneNote(brain, 'Shape changes restart the run; activation applies live.');
    tuneRange(brain, {
      id: 'tune-nn-depth',
      label: 'Hidden depth',
      tip: 'Number of hidden layers; changing this restarts the run',
      min: ranges.hiddenDepth[0],
      max: ranges.hiddenDepth[1],
      step: 1,
      value: tuning.nn.hidden.length,
      format: (value) => `${value} layer${value === 1 ? '' : 's'}`,
      onChange: (value) => {
        const current = harness.getTuning().nn.hidden;
        const next = [];
        for (let i = 0; i < value; i++) {
          next.push(current[i] != null ? current[i] : current[current.length - 1] || 16);
        }
        applyTune({ nn: { hidden: next } }, { rebuild: true });
      }
    });
    for (let i = 0; i < tuning.nn.hidden.length; i++) {
      tuneRange(brain, {
        id: `tune-nn-width-${i}`,
        label: `Hidden ${i + 1} width`,
        tip: `Neurons in hidden layer ${i + 1}; changing this restarts the run`,
        min: ranges.hiddenWidth[0],
        max: ranges.hiddenWidth[1],
        step: 1,
        value: tuning.nn.hidden[i],
        format: (value) => String(value),
        onChange: (value) => {
          const current = harness.getTuning().nn.hidden.slice();
          current[i] = value;
          applyTune({ nn: { hidden: current } }, { rebuild: true });
        }
      });
    }
    tuneSelect(brain, {
      id: 'tune-nn-activation',
      label: 'Hidden activation',
      tip: 'Activation function used by hidden neurons; applies live',
      value: tuning.nn.hiddenActivation,
      options: Racer.tuning.hiddenActivations.map((name) => ({
        value: name,
        label: name.toUpperCase()
      })),
      onChange: (value) => applyTune({ nn: { hiddenActivation: value } })
    });

    const inputs = tuneSection('inputs', 'INPUTS');
    tuneNote(inputs, 'Input toggles restart the run; sensor range applies live.');
    const inputGrid = document.createElement('div');
    inputGrid.className = 'tune-toggle-grid';
    for (let i = 0; i < tuning.nn.inputs.rays.length; i++) {
      const angle = config.sensors.anglesDeg[i];
      const angleLabel = `${angle > 0 ? '+' : ''}${angle}\u00b0`;
      tuneToggle(inputGrid, {
        id: `tune-input-ray-${i}`,
        label: `${angleLabel} ray`,
        tip: `Feed the ${angleLabel} ray sensor into the network; toggling restarts the run`,
        checked: tuning.nn.inputs.rays[i],
        onChange: (checked) => {
          const current = harness.getTuning().nn.inputs.rays.slice();
          current[i] = checked;
          applyTune({ nn: { inputs: { rays: current } } }, { rebuild: true });
        }
      });
    }
    const features = [
      { key: 'speed', label: 'Speed', tip: 'Feed current speed into the network; toggling restarts the run' },
      { key: 'heading', label: 'Heading', tip: 'Feed heading error as sin and cos into the network; toggling restarts the run' },
      { key: 'lateral', label: 'Lateral', tip: "Feed the car's offset from the track center into the network; toggling restarts the run" },
      { key: 'steer', label: 'Steer', tip: 'Feed the current steering angle into the network; toggling restarts the run' }
    ];
    for (const feature of features) {
      tuneToggle(inputGrid, {
        id: `tune-input-${feature.key}`,
        label: feature.label,
        tip: feature.tip,
        checked: tuning.nn.inputs[feature.key],
        onChange: (checked) => {
          applyTune({ nn: { inputs: { [feature.key]: checked } } }, { rebuild: true });
        }
      });
    }
    inputs.appendChild(inputGrid);
    tuneRange(inputs, {
      id: 'tune-sensors-range',
      label: 'Sensor range',
      tip: 'How far ahead each ray sensor detects the track; applies live',
      min: ranges.sensorsRange[0],
      max: ranges.sensorsRange[1],
      step: 5,
      value: tuning.sensors.range,
      format: (value) => `${value}px`,
      onInput: (value) => applyTune({ sensors: { range: value } })
    });

    const car = tuneSection('sim', 'CAR');
    tuneNote(car, 'Applies immediately to the current run and cars.');
    tuneRange(car, {
      id: 'tune-sim-decision',
      label: 'Reaction interval',
      tip: 'Simulation ticks between network decisions; higher means slower reactions',
      min: ranges.decisionEvery[0],
      max: ranges.decisionEvery[1],
      step: 1,
      value: tuning.sim.decisionEvery,
      format: (value) => `${value} tick${value === 1 ? '' : 's'}`,
      onInput: (value) => applyTune({ sim: { decisionEvery: value } })
    });
    tuneRange(car, {
      id: 'tune-car-maxSpeed',
      label: 'Max speed',
      tip: 'Top speed of the car in pixels per second',
      min: ranges.maxSpeed[0],
      max: ranges.maxSpeed[1],
      step: 5,
      value: tuning.car.maxSpeed,
      format: (value) => `${value}px/s`,
      onInput: (value) => applyTune({ car: { maxSpeed: value } })
    });
    tuneRange(car, {
      id: 'tune-car-accel',
      label: 'Acceleration',
      tip: 'Forward acceleration in pixels per second squared',
      min: ranges.accel[0],
      max: ranges.accel[1],
      step: 5,
      value: tuning.car.accel,
      format: (value) => String(value),
      onInput: (value) => applyTune({ car: { accel: value } })
    });
    tuneRange(car, {
      id: 'tune-car-brake',
      label: 'Braking',
      tip: 'Braking deceleration in pixels per second squared',
      min: ranges.brakeDecel[0],
      max: ranges.brakeDecel[1],
      step: 10,
      value: tuning.car.brakeDecel,
      format: (value) => String(value),
      onInput: (value) => applyTune({ car: { brakeDecel: value } })
    });
    const steerDeg = Math.round((tuning.car.maxSteer * 180) / Math.PI);
    tuneRange(car, {
      id: 'tune-car-steer',
      label: 'Max steer',
      tip: 'Maximum steering angle; applies live',
      min: ranges.maxSteerDeg[0],
      max: ranges.maxSteerDeg[1],
      step: 1,
      value: steerDeg,
      format: (value) => `${value}\u00b0`,
      onInput: (value) => applyTune({ car: { maxSteer: (value * Math.PI) / 180 } })
    });
    tuneRange(car, {
      id: 'tune-car-grip',
      label: 'Surface grip',
      tip: 'Tire grip on the track; lower values make fast corners slide more',
      min: ranges.surfaceGrip[0],
      max: ranges.surfaceGrip[1],
      step: 0.05,
      value: tuning.car.surfaceGrip,
      format: (value) => Number(value).toFixed(2),
      onInput: (value) => applyTune({ car: { surfaceGrip: value } })
    });

    syncTuneValues(tuning);
  }

  function randomizeTune() {
    let result;
    try {
      result = harness.randomizeTuning();
    } catch (error) {
      setPopStatus(error.message, true);
      return;
    }
    buildTuneControls();
    setPopStatus(result.restarted ? 'Randomized — run restarted' : 'Randomized');
    lastBrainMetaKey = '';
    drawBrain(true);
    updateDom();
    if (Racer.refreshView) Racer.refreshView();
  }

  function resetTune() {
    const result = harness.resetTuning();
    buildTuneControls();
    setPopStatus(result.restarted ? 'Defaults restored — run restarted' : 'Defaults restored');
    lastBrainMetaKey = '';
    drawBrain(true);
    updateDom();
    if (Racer.refreshView) Racer.refreshView();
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
  ui.tune.addEventListener('click', () => setTuneOpen(!tuneOpen));
  ui.tuneRandom.addEventListener('click', randomizeTune);
  ui.tuneReset.addEventListener('click', resetTune);
  ui.brainAuto.addEventListener('click', toggleAuto);
  ui.map.addEventListener('click', () => setMapOpen(!mapOpen));
  ui.more.addEventListener('click', () => setMoreOpen(!moreOpen));
  ui.backdrop.addEventListener('click', () => closeCompactSheets(true));
  ui.mapPanel.addEventListener('click', toggleCameraFitFollow);
  ui.mapPanel.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    toggleCameraFitFollow();
  });
  ui.camera.addEventListener('click', cycleCameraView);
  Racer.createCameraGestures(canvas, harness, {
    onZoom: () => {
      updateTrackUi();
      drawMap();
    }
  });
  ui.runTime.addEventListener('change', (e) => applyTimeSetting(e.target.value));
  ui.lapLimit.addEventListener('change', (e) => applyLapSetting(e.target.value));
  ui.track.addEventListener('change', (e) => applyTrack(e.target.value));

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isCompact() && (moreOpen || brainOpen || mapOpen || tuneOpen)) {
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
      cycleCameraView();
    } else if (key === 'm' || key === 'M') {
      setMapOpen(!mapOpen);
    } else if (key === 'n' || key === 'N') {
      setBrainOpen(!brainOpen);
    } else if (key === 'a' || key === 'A') {
      toggleAuto();
    } else if (key === 't' || key === 'T') {
      setTuneOpen(!tuneOpen);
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
    const hud = document.getElementById('hud');
    if (hud) {
      const hudHeight = Math.ceil(hud.getBoundingClientRect().height);
      root.style.setProperty('--mobile-hud-height', `${hudHeight}px`);
    }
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
    tuneOpen = false;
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
    const hudNode = document.getElementById('hud');
    if (hudNode) new ResizeObserver(syncDockMetrics).observe(hudNode);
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
  buildTuneControls();
  syncSheetUi();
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
