(function (Racer) {
  'use strict';

  const COLORS = {
    asphalt: '#252c35',
    inner: '#0b1117',
    centerline: 'rgba(232, 238, 245, 0.16)',
    bale: '#c9a64e',
    car: 'rgba(180, 195, 210, 0.55)',
    leader: '#ffd34d',
    viewport: 'rgba(232, 238, 245, 0.35)'
  };

  function createMinimap(canvas, config) {
    const ctx = canvas.getContext('2d');
    let dpr = 1;
    let width = 0;
    let height = 0;
    let stats = { cars: 0, leader: -1, width: 0, height: 0 };

    function ensureSize() {
      const nextDpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
      const nextWidth = canvas.clientWidth || 0;
      const nextHeight = canvas.clientHeight || 0;
      if (nextWidth === width && nextHeight === height && nextDpr === dpr) return false;
      width = nextWidth;
      height = nextHeight;
      dpr = nextDpr;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      return true;
    }

    function loopPath(loop) {
      ctx.beginPath();
      ctx.moveTo(loop[0][0], loop[0][1]);
      for (let i = 1; i < loop.length; i++) ctx.lineTo(loop[i][0], loop[i][1]);
      ctx.closePath();
    }

    function draw(state) {
      ensureSize();
      if (width < 10 || height < 10) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const track = state && state.track;
      if (!track) {
        stats = { cars: 0, leader: -1, width, height };
        return;
      }

      const bounds = track.bounds;
      const bw = bounds.maxX - bounds.minX;
      const bh = bounds.maxY - bounds.minY;
      const pad = 8;
      const scale = Math.min((width - pad * 2) / bw, (height - pad * 2) / bh);
      const ox = (width - bw * scale) / 2 - bounds.minX * scale;
      const oy = (height - bh * scale) / 2 - bounds.minY * scale;

      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(scale, scale);

      loopPath(track.outerLoop);
      ctx.fillStyle = COLORS.asphalt;
      ctx.fill();

      loopPath(track.innerLoop);
      ctx.fillStyle = COLORS.inner;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(track.cx[0], track.cy[0]);
      for (let i = 1; i < track.count; i++) ctx.lineTo(track.cx[i], track.cy[i]);
      ctx.closePath();
      ctx.lineWidth = 1 / scale;
      ctx.strokeStyle = COLORS.centerline;
      ctx.stroke();

      if (track.bales.length) {
        ctx.fillStyle = COLORS.bale;
        for (const bale of track.bales) {
          ctx.beginPath();
          ctx.moveTo(bale.corners[0][0], bale.corners[0][1]);
          for (let i = 1; i < bale.corners.length; i++) {
            ctx.lineTo(bale.corners[i][0], bale.corners[i][1]);
          }
          ctx.closePath();
          ctx.fill();
        }
      }

      const leaderIndex =
        state.leaderIndex != null && state.leaderIndex >= 0
          ? state.leaderIndex
          : state.bestIndex != null
            ? state.bestIndex
            : -1;
      let carsDrawn = 0;
      if (state.cars) {
        for (let i = 0; i < state.cars.length; i++) {
          const car = state.cars[i];
          if (!car || !car.alive) continue;
          carsDrawn++;
          const isLeader = i === leaderIndex;
          ctx.beginPath();
          ctx.arc(car.x, car.y, (isLeader ? 5 : 2.4) / scale, 0, Math.PI * 2);
          ctx.fillStyle = isLeader ? COLORS.leader : COLORS.car;
          ctx.fill();
        }
      }

      const camera = state.camera;
      if (camera && camera.mode === 'follow') {
        const x0 = camera.centerX - camera.visibleW / 2;
        const y0 = camera.centerY - camera.visibleH / 2;
        ctx.lineWidth = 1.2 / scale;
        ctx.strokeStyle = COLORS.viewport;
        ctx.setLineDash([6 / scale, 5 / scale]);
        ctx.strokeRect(x0, y0, camera.visibleW, camera.visibleH);
        ctx.setLineDash([]);
      }

      ctx.restore();
      stats = { cars: carsDrawn, leader: leaderIndex, width, height };
    }

    window.addEventListener('resize', () => ensureSize());

    return {
      draw,
      get stats() {
        return stats;
      }
    };
  }

  Racer.createMinimap = createMinimap;
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
