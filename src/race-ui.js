(function (Racer) {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const config = Racer.config;
  const root = document.documentElement;
  const canvas = document.getElementById('stage');
  const trackSelect = document.getElementById('selTrack');
  const speedNode = document.getElementById('hudSpeed');
  const lapNode = document.getElementById('hudLap');
  const lapPctNode = document.getElementById('hudLapPct');
  const timeNode = document.getElementById('hudTime');
  const statusNode = document.getElementById('raceStatus');
  const restartBtn = document.getElementById('btnRaceRestart');
  const pauseBtn = document.getElementById('btnRacePause');
  const gripInput = document.getElementById('selGrip');
  const gripValue = document.getElementById('gripValue');
  const gripRange = (Racer.tuning && Racer.tuning.ranges.surfaceGrip) || [0.15, 1.5];

  const initialTrackDef =
    Racer.getTrackDef(params.get('track')) ||
    Racer.getTrackDef(config.track.defaultId) ||
    Racer.trackDefs[0];
  const renderer = Racer.createRenderer(canvas, config);
  const track = Racer.buildTrack(initialTrackDef);
  const harness = Racer.createHarness({
    config,
    track,
    renderer,
    cameraMode: 'follow'
  });

  Racer.track = track;
  Racer.renderer = renderer;
  Racer.harness = harness;

  const held = { left: false, right: false, gas: false, brake: false };
  let paused = false;
  let accumulator = 0;
  let lastTime = performance.now();
  let lastHud = 0;
  let syncedHeight = 0;
  let syncedTop = 0;
  let viewportFrame = 0;

  const KEY_ACTIONS = {
    ArrowLeft: 'left',
    KeyA: 'left',
    ArrowRight: 'right',
    KeyD: 'right',
    ArrowUp: 'gas',
    KeyW: 'gas',
    ArrowDown: 'brake',
    KeyS: 'brake'
  };

  const touchBindings = [
    ['btnLeft', 'left'],
    ['btnRight', 'right'],
    ['btnGas', 'gas'],
    ['btnBrake', 'brake']
  ];

  function syncInput() {
    harness.setInput({
      steer: (held.right ? 1 : 0) - (held.left ? 1 : 0),
      throttle: held.gas ? 1 : 0,
      brake: held.brake ? 1 : 0
    });
  }

  function clearHeld() {
    for (const key of Object.keys(held)) held[key] = false;
    for (const [id] of touchBindings) {
      const node = document.getElementById(id);
      if (node) node.classList.remove('active');
    }
    syncInput();
  }

  function setPaused(value) {
    paused = !!value;
    pauseBtn.textContent = paused ? 'Resume' : 'Pause';
    if (paused) accumulator = 0;
  }

  function restart() {
    clearHeld();
    setPaused(false);
    harness.startManual();
    harness.setCameraMode('follow');
    renderer.resetCamera();
    accumulator = 0;
    harness.render({ snapCamera: true, dtSim: 0, dtReal: 0 });
    updateHud();
  }

  function selectTrack(id) {
    if (!id || id === harness.state.track.id) return;
    harness.setTrackById(id);
    Racer.track = harness.state.track;
    trackSelect.value = id;
    restart();
  }

  function updateHud() {
    const st = harness.state;
    const car = st.cars[0];
    const trackNow = st.track;
    const total = trackNow ? trackNow.totalLength : 1;
    const speed = car ? Math.round(car.speed) : 0;
    speedNode.textContent = String(speed);
    const progress = car ? ((car.progress % total) + total) % total : 0;
    lapNode.textContent = String(car ? (car.laps || 0) + 1 : 1);
    lapPctNode.textContent = `${Math.floor((progress / total) * 100)}%`;
    timeNode.textContent = st.simTime.toFixed(1);

    let text = 'Arrow keys or touch controls to drive';
    let crashed = false;
    if (!car) {
      text = 'Ready';
    } else if (!car.alive) {
      crashed = true;
      const reason = car.reason === 'wall' || car.reason === 'bale' ? 'Hit the barrier' : 'Car stopped';
      text = `${reason} — press R or tap Restart`;
    } else if (paused) {
      text = 'Paused';
    }
    statusNode.textContent = text;
    statusNode.classList.toggle('crashed', crashed);
  }

  function bindTouch(id, action) {
    const node = document.getElementById(id);
    const pointers = new Set();
    const press = (event) => {
      event.preventDefault();
      pointers.add(event.pointerId);
      try {
        node.setPointerCapture(event.pointerId);
      } catch (error) {
        // Synthetic events and older browsers may not support capture.
      }
      held[action] = true;
      node.classList.add('active');
    };
    const release = (event) => {
      pointers.delete(event.pointerId);
      if (pointers.size > 0) return;
      held[action] = false;
      node.classList.remove('active');
    };
    node.addEventListener('pointerdown', press);
    node.addEventListener('pointerup', release);
    node.addEventListener('pointercancel', release);
    node.addEventListener('lostpointercapture', release);
    node.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  for (const [id, action] of touchBindings) bindTouch(id, action);

  restartBtn.addEventListener('click', restart);
  pauseBtn.addEventListener('click', () => setPaused(!paused));
  trackSelect.addEventListener('change', (event) => selectTrack(event.target.value));

  window.addEventListener('keydown', (event) => {
    const typing =
      event.target && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);
    if (event.code === 'KeyR' && !typing) {
      event.preventDefault();
      restart();
      return;
    }
    if (event.code === 'Space' && !typing) {
      event.preventDefault();
      setPaused(!paused);
      return;
    }
    const action = KEY_ACTIONS[event.code];
    if (!action || typing) return;
    event.preventDefault();
    held[action] = true;
    syncInput();
  });

  window.addEventListener('keyup', (event) => {
    const action = KEY_ACTIONS[event.code];
    if (!action) return;
    event.preventDefault();
    held[action] = false;
    syncInput();
  });

  window.addEventListener('blur', clearHeld);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearHeld();
  });

  function syncViewportMetrics() {
    const viewport = window.visualViewport;
    const height = Math.max(
      1,
      viewport && viewport.height > 0 ? viewport.height : window.innerHeight
    );
    const top = Math.max(0, viewport && viewport.offsetTop ? viewport.offsetTop : 0);
    if (Math.abs(height - syncedHeight) < 0.1 && Math.abs(top - syncedTop) < 0.1) {
      return false;
    }
    syncedHeight = height;
    syncedTop = top;
    root.style.setProperty('--app-height', `${height}px`);
    root.style.setProperty('--app-top', `${top}px`);
    return true;
  }

  function handleResize() {
    syncViewportMetrics();
    renderer.resize();
    harness.render({ snapCamera: true });
  }

  function scheduleViewportSync() {
    if (viewportFrame) return;
    viewportFrame = window.requestAnimationFrame(() => {
      viewportFrame = 0;
      handleResize();
    });
  }

  if (window.ResizeObserver) {
    new ResizeObserver(handleResize).observe(canvas);
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', scheduleViewportSync);
    window.visualViewport.addEventListener('scroll', scheduleViewportSync);
  }
  window.addEventListener('resize', scheduleViewportSync);
  window.addEventListener('orientationchange', scheduleViewportSync);

  function setGrip(value) {
    const raw = Number(value);
    const next = Racer.math.clamp(
      Number.isFinite(raw) ? raw : config.car.surfaceGrip,
      gripRange[0],
      gripRange[1]
    );
    config.car.surfaceGrip = next;
    gripInput.min = String(gripRange[0]);
    gripInput.max = String(gripRange[1]);
    gripInput.value = String(next);
    gripValue.textContent = next.toFixed(2);
  }

  const queryGrip = params.get('grip');
  gripInput.addEventListener('input', (event) => setGrip(event.target.value));
  setGrip(queryGrip != null && queryGrip !== '' ? queryGrip : config.car.surfaceGrip);

  for (const option of harness.getTracks()) {
    const node = document.createElement('option');
    node.value = option.id;
    node.textContent = option.name;
    trackSelect.appendChild(node);
  }
  trackSelect.value = harness.state.track.id;

  syncViewportMetrics();
  renderer.resize();
  restart();

  Racer.ready = true;
  Racer.race = {
    restart,
    selectTrack,
    setPaused,
    setGrip,
    get held() {
      return Object.assign({}, held);
    },
    get paused() {
      return paused;
    },
    get grip() {
      return config.car.surfaceGrip;
    }
  };

  function frame(now) {
    const elapsed = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;
    syncInput();

    let steps = 0;
    if (!paused) {
      accumulator += elapsed;
      const dt = config.sim.dt;
      while (accumulator >= dt && steps < 6) {
        harness.tick(1);
        accumulator -= dt;
        steps++;
      }
      if (accumulator > dt * 4) accumulator = dt * 4;
    }

    harness.render({ dtSim: steps * config.sim.dt, dtReal: elapsed });
    if (now - lastHud > 80) {
      lastHud = now;
      updateHud();
    }
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
