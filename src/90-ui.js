(function (Racer) {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const headless = params.get('mode') === 'headless';
  if (headless) document.body.classList.add('headless');

  const canvas = document.getElementById('stage');
  const renderer = Racer.createRenderer(canvas, Racer.config);

  renderer.draw({ note: 'scaffold ok' });
  document.body.classList.add('ready');

  Racer.ready = true;
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
