(function (Racer) {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const headless = params.get('mode') === 'headless';
  if (headless) document.body.classList.add('headless');

  const canvas = document.getElementById('stage');
  const renderer = Racer.createRenderer(canvas, Racer.config);
  const track = Racer.buildTrack(Racer.config);
  const harness = Racer.createHarness({ config: Racer.config, track, renderer });

  Racer.track = track;
  Racer.renderer = renderer;
  Racer.harness = harness;

  const dt = Racer.config.sim.dt;
  let paused = headless;
  let accumulator = 0;
  let lastTime = performance.now();

  function frame(now) {
    const elapsed = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;
    if (!paused) {
      accumulator += elapsed;
      let guard = 0;
      while (accumulator >= dt && guard++ < 8) {
        harness.step(1);
        accumulator -= dt;
        const car = harness.state.cars[0];
        if (harness.state.mode === 'demo' && car && (!car.alive || car.finished)) {
          harness.startDemo();
          accumulator = 0;
          break;
        }
      }
    }
    requestAnimationFrame(frame);
  }

  document.body.classList.add('ready');
  Racer.ready = true;
  requestAnimationFrame(frame);
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
