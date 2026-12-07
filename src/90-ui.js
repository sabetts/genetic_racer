(function (Racer) {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const headless = params.get('mode') === 'headless';
  if (headless) document.body.classList.add('headless');

  const canvas = document.getElementById('stage');
  const renderer = Racer.createRenderer(canvas, Racer.config);
  const track = Racer.buildTrack(Racer.config);

  renderer.draw({ track, note: 'track only' });
  document.body.classList.add('ready');

  Racer.track = track;
  Racer.renderer = renderer;
  Racer.ready = true;
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
