(function (Racer) {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const headless = params.get('mode') === 'headless';
  if (headless) document.body.classList.add('headless');

  const config = Racer.config;
  const canvas = document.getElementById('stage');
  const spark = document.getElementById('spark');
  const brainCanvas = document.getElementById('brainCanvas');
  const renderer = Racer.createRenderer(canvas, config);
  const brainView = Racer.createNetView(brainCanvas, config);
  const track = Racer.buildTrack(config);
  const harness = Racer.createHarness({ config, track, renderer });

  Racer.track = track;
  Racer.renderer = renderer;
  Racer.brainView = brainView;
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
    restart: el('btnRestart'),
    save: el('btnSave'),
    brain: el('btnBrain'),
    brainCar: el('brainCar'),
    brainMeta: el('brainMeta'),
    brainAuto: el('btnBrainAuto'),
    brainLegendLeft: el('brainLegendLeft'),
    brainLegendRight: el('brainLegendRight'),
    onlyBest: el('chkBest')
  };

  const speeds = [1, 2, 4, 8, 16];
  let speedIndex = 0;
  let paused = headless;
  let restartSeed = config.seed;
  let lastTime = performance.now();
  let lastDom = 0;
  let accumulator = 0;
  let sparkKey = '';
  let brainOpen = headless ? params.get('brain') === '1' : true;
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

  function setOnlyBest(value) {
    ui.onlyBest.checked = value;
    harness.setOnlyBest(value);
  }

  ui.pause.addEventListener('click', () => setPaused(!paused));
  ui.speed.addEventListener('click', () => cycleSpeed(1));
  ui.restart.addEventListener('click', restart);
  ui.save.addEventListener('click', saveBest);
  ui.brain.addEventListener('click', () => setBrainOpen(!brainOpen));
  ui.brainAuto.addEventListener('click', toggleAuto);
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

    if (!paused) {
      accumulator += elapsed * speeds[speedIndex];
      const budget = Math.ceil(speeds[speedIndex] * 3) + 8;
      let steps = 0;
      while (accumulator >= config.sim.dt && steps < budget) {
        harness.tick(1);
        accumulator -= config.sim.dt;
        steps++;
      }
      if (accumulator > config.sim.dt * 4) accumulator = config.sim.dt * 4;
    }

    harness.render();
    drawBrain();
    if (now - lastDom > 100) {
      lastDom = now;
      updateDom();
    }
    requestAnimationFrame(frame);
  }

  function refreshView() {
    harness.render();
    drawBrain(true);
    updateDom();
  }

  Racer.refreshView = refreshView;

  harness.resetEvolution(config.seed);
  document.body.classList.add('ready');
  setBrainOpen(brainOpen);
  syncAutoUi();
  refreshView();
  Racer.ready = true;

  if (!headless) {
    requestAnimationFrame(frame);
  }
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
