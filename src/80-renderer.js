(function (Racer) {
  'use strict';

  function createRenderer(canvas, config) {
    const ctx = canvas.getContext('2d');
    const logicalWidth = config.render.logicalWidth;
    const logicalHeight = config.render.logicalHeight;
    let dpr = 1;

    function resize() {
      dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
      canvas.width = Math.round(logicalWidth * dpr);
      canvas.height = Math.round(logicalHeight * dpr);
      canvas.style.aspectRatio = `${logicalWidth} / ${logicalHeight}`;
    }

    function draw(state) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const g = ctx.createLinearGradient(0, 0, logicalWidth, logicalHeight);
      g.addColorStop(0, '#0e171f');
      g.addColorStop(1, '#091016');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, logicalWidth, logicalHeight);

      ctx.fillStyle = '#e8eef5';
      ctx.font = '600 20px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('RACER', 32, 46);
      ctx.fillStyle = '#8fa1b3';
      ctx.font = '14px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(state && state.note ? state.note : 'world loading', 32, 70);
    }

    resize();
    window.addEventListener('resize', resize);
    return { draw, resize, get dpr() { return dpr; }, logicalWidth, logicalHeight };
  }

  Racer.createRenderer = createRenderer;
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
