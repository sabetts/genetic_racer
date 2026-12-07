(function (Racer) {
  'use strict';

  const TAU = Math.PI * 2;
  const { clamp } = Racer.math;
  const COLORS = {
    bg0: '#0b1117',
    bg1: '#0d151c',
    grass: '#122018',
    asphalt: '#2b323b',
    asphaltEdge: '#343d47',
    curbLight: '#d7dde6',
    curbDark: '#d24b3f',
    bale: '#c9a64e',
    baleEdge: '#7d6428',
    baleBand: '#8c7334',
    baleShadow: 'rgba(0, 0, 0, 0.28)',
    centerline: 'rgba(233, 240, 248, 0.22)',
    best: '#ffd34d',
    hud: 'rgba(232, 238, 245, 0.85)',
    hudMuted: 'rgba(143, 161, 179, 0.8)'
  };

  function createRenderer(canvas, config) {
    const ctx = canvas.getContext('2d', { alpha: false });
    let dpr = 1;
    let cssWidth = 0;
    let cssHeight = 0;
    let camera = {
      scale: 1,
      ox: 0,
      oy: 0,
      centerX: 0,
      centerY: 0,
      velX: 0,
      velY: 0,
      visibleW: 0,
      visibleH: 0,
      mode: 'fit',
      targetCenterX: 0,
      targetCenterY: 0,
      targetScale: 1,
      panning: false,
      initialized: false,
      recenter: 0,
      runToken: -1
    };
    let lastStats = { carsDrawn: 0, width: 0, height: 0, scale: 1 };

    function resize() {
      dpr = Math.max(1, Math.min(2.5, window.devicePixelRatio || 1));
      cssWidth = canvas.clientWidth || window.innerWidth;
      cssHeight = canvas.clientHeight || window.innerHeight;
      canvas.width = Math.max(1, Math.round(cssWidth * dpr));
      canvas.height = Math.max(1, Math.round(cssHeight * dpr));
    }

    function fitTarget(track) {
      const bounds = track.bounds;
      const bw = bounds.maxX - bounds.minX;
      const bh = bounds.maxY - bounds.minY;
      const pad = config.render.padding;
      const scale = Math.min(
        (cssWidth - pad * 2) / Math.max(1, bw),
        (cssHeight - pad * 2) / Math.max(1, bh)
      );
      return {
        mode: 'fit',
        centerX: (bounds.minX + bounds.maxX) / 2,
        centerY: (bounds.minY + bounds.maxY) / 2,
        scale
      };
    }

    function followTarget(track, state) {
      const leaderIndex =
        state.leaderIndex != null && state.leaderIndex >= 0
          ? state.leaderIndex
          : state.bestIndex;
      const car = state.cars && leaderIndex >= 0 ? state.cars[leaderIndex] : null;
      const span = track.cameraSpan || 700;
      const scale = Math.min(cssWidth, cssHeight) / span;

      if (!car) {
        if (camera.initialized && camera.mode === 'follow') {
          return {
            mode: 'follow',
            centerX: camera.targetCenterX,
            centerY: camera.targetCenterY,
            scale: camera.targetScale
          };
        }
        const look = config.render.cameraLookAhead;
        return {
          mode: 'follow',
          centerX: track.startX + Math.cos(track.startHeading) * look,
          centerY: track.startY + Math.sin(track.startHeading) * look,
          scale
        };
      }

      const look = config.render.cameraLookAhead * 0.55 + car.speed * 0.28;
      return {
        mode: 'follow',
        centerX: car.x + Math.cos(car.heading) * look,
        centerY: car.y + Math.sin(car.heading) * look,
        scale
      };
    }

    function updateCameraTransform() {
      camera.ox = cssWidth / 2 - camera.centerX * camera.scale;
      camera.oy = cssHeight / 2 - camera.centerY * camera.scale;
      camera.visibleW = cssWidth / camera.scale;
      camera.visibleH = cssHeight / camera.scale;
    }

    function smoothDampAxis(current, target, velocity, smoothTime, maxSpeed, dt) {
      const time = Math.max(0.0001, smoothTime);
      const omega = 2 / time;
      const x = omega * dt;
      const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
      const maxChange = maxSpeed * time;
      const change = clamp(current - target, -maxChange, maxChange);
      const clampedTarget = current - change;
      const temp = (velocity + omega * change) * dt;
      let nextVelocity = (velocity - omega * temp) * decay;
      let output = clampedTarget + (change + temp) * decay;
      if ((target - current > 0) === output > target) {
        output = target;
        nextVelocity = (output - target) / dt;
      }
      return { value: output, velocity: nextVelocity };
    }

    function setCamera(track, state) {
      const mode = state.cameraMode || track.camera || 'fit';
      const target = mode === 'fit' ? fitTarget(track) : followTarget(track, state);

      if (state.runToken != null && state.runToken !== camera.runToken) {
        camera.runToken = state.runToken;
        if (camera.initialized && mode === 'follow') {
          camera.recenter = config.render.cameraResetSeconds;
        }
      }

      const snap = !!state.snapCamera || !camera.initialized;
      const dt = clamp(Math.max(state.dtSim || 0, state.dtReal || 0), 0, 0.5);
      if (snap) {
        camera.centerX = target.centerX;
        camera.centerY = target.centerY;
        camera.scale = target.scale;
        camera.velX = 0;
        camera.velY = 0;
        camera.recenter = 0;
      } else if (dt > 0) {
        const recentering = camera.recenter > 0 && mode === 'follow';
        let smoothTime;
        if (recentering) {
          smoothTime = config.render.cameraResetSmoothTime;
        } else {
          const follow =
            state.cameraFollow != null ? state.cameraFollow : config.render.cameraFollowDefault;
          smoothTime =
            config.render.cameraFollowSmoothSlow +
            (config.render.cameraFollowSmoothFast - config.render.cameraFollowSmoothSlow) * follow;
        }
        const maxSpeed = recentering
          ? config.render.cameraResetMaxSpeed
          : config.render.cameraMaxSpeed;

        const sx = smoothDampAxis(camera.centerX, target.centerX, camera.velX, smoothTime, maxSpeed, dt);
        camera.centerX = sx.value;
        camera.velX = sx.velocity;
        const sy = smoothDampAxis(camera.centerY, target.centerY, camera.velY, smoothTime, maxSpeed, dt);
        camera.centerY = sy.value;
        camera.velY = sy.velocity;

        const zoomBlend = 1 - Math.exp(-config.render.cameraZoomRate * dt);
        camera.scale += (target.scale - camera.scale) * zoomBlend;
      }

      if (camera.recenter > 0 && dt > 0) camera.recenter = Math.max(0, camera.recenter - dt);

      camera.mode = target.mode;
      camera.targetCenterX = target.centerX;
      camera.targetCenterY = target.centerY;
      camera.targetScale = target.scale;
      const distanceToTarget = Math.hypot(
        camera.centerX - target.centerX,
        camera.centerY - target.centerY
      );
      camera.panning =
        distanceToTarget * camera.scale > 1 ||
        Math.abs(camera.scale - target.scale) > camera.scale * 0.002;
      if (camera.recenter > 0 && distanceToTarget * camera.scale < 1) camera.recenter = 0;

      updateCameraTransform();
      camera.initialized = true;
    }

    function resetCamera() {
      camera.initialized = false;
      camera.panning = false;
      camera.velX = 0;
      camera.velY = 0;
      camera.recenter = 0;
    }

    function worldPath(loop) {
      const path = new Path2D();
      path.moveTo(loop[0][0], loop[0][1]);
      for (let i = 1; i < loop.length; i++) path.lineTo(loop[i][0], loop[i][1]);
      path.closePath();
      return path;
    }

    function strokeLoop(loop, width, color) {
      ctx.beginPath();
      ctx.moveTo(loop[0][0], loop[0][1]);
      for (let i = 1; i < loop.length; i++) ctx.lineTo(loop[i][0], loop[i][1]);
      ctx.closePath();
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    }

    function drawBackground() {
      const g = ctx.createLinearGradient(0, 0, cssWidth, cssHeight);
      g.addColorStop(0, COLORS.bg0);
      g.addColorStop(1, COLORS.bg1);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cssWidth, cssHeight);
    }

    function drawTrack(track) {
      const outer = worldPath(track.outerLoop);
      ctx.fillStyle = COLORS.asphalt;
      ctx.fill(outer);

      ctx.fillStyle = COLORS.grass;
      ctx.fill(worldPath(track.innerLoop));

      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
      ctx.font = '700 72px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('RACER', (track.bounds.minX + track.bounds.maxX) / 2, (track.bounds.minY + track.bounds.maxY) / 2);
      ctx.restore();

      ctx.save();
      ctx.setLineDash([14, 16]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLORS.centerline;
      ctx.beginPath();
      ctx.moveTo(track.cx[0], track.cy[0]);
      for (let i = 1; i < track.count; i++) ctx.lineTo(track.cx[i], track.cy[i]);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      strokeLoop(track.wallLoops[0], 8, COLORS.curbLight);
      strokeLoop(track.wallLoops[1], 8, COLORS.curbLight);
      ctx.save();
      ctx.setLineDash([16, 16]);
      ctx.lineWidth = 8;
      ctx.strokeStyle = COLORS.curbDark;
      for (const loop of track.wallLoops) {
        ctx.beginPath();
        ctx.moveTo(loop[0][0], loop[0][1]);
        for (let i = 1; i < loop.length; i++) ctx.lineTo(loop[i][0], loop[i][1]);
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();

      drawStartLine(track);
      drawBales(track);
    }

    function drawStartLine(track) {
      const i = track.startIndex;
      const px = track.cx[i];
      const py = track.cy[i];
      const nx = track.normalX[i];
      const ny = track.normalY[i];
      const tx = track.tangentX[i];
      const ty = track.tangentY[i];
      const half = track.halfWidths ? track.halfWidths[i] : track.halfWidth;
      const blocks = 10;
      const blockLen = 7;
      const blockWidth = (half * 2) / blocks;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.atan2(ty, tx));
      for (let b = 0; b < blocks; b++) {
        const offset = -half + blockWidth * (b + 0.5);
        ctx.fillStyle = b % 2 === 0 ? '#e9eef5' : '#151b22';
        ctx.fillRect(-blockLen / 2, offset - blockWidth / 2, blockLen, blockWidth);
      }
      ctx.restore();
    }

    function roundedRectPath(x, y, w, h, radius) {
      const r = Math.min(radius, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.arcTo(x + w, y, x + w, y + r, r);
      ctx.lineTo(x + w, y + h - r);
      ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
      ctx.lineTo(x + r, y + h);
      ctx.arcTo(x, y + h, x, y + h - r, r);
      ctx.lineTo(x, y + r);
      ctx.arcTo(x, y, x + r, y, r);
      ctx.closePath();
    }

    function drawBales(track) {
      if (!track.bales || !track.bales.length) return;
      for (const bale of track.bales) {
        ctx.save();
        ctx.translate(bale.x, bale.y);
        ctx.rotate(bale.angle);
        const x = -bale.length / 2;
        const y = -bale.width / 2;

        roundedRectPath(x + 3, y + 3, bale.length, bale.width, 3);
        ctx.fillStyle = COLORS.baleShadow;
        ctx.fill();

        roundedRectPath(x, y, bale.length, bale.width, 3);
        ctx.fillStyle = COLORS.bale;
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = COLORS.baleEdge;
        ctx.stroke();

        ctx.strokeStyle = COLORS.baleBand;
        ctx.lineWidth = 1.2;
        for (const fraction of [-1 / 6, 1 / 6]) {
          const bandX = bale.length * fraction;
          ctx.beginPath();
          ctx.moveTo(bandX, -bale.width / 2 + 1);
          ctx.lineTo(bandX, bale.width / 2 - 1);
          ctx.stroke();
        }

        ctx.strokeStyle = 'rgba(125, 100, 40, 0.55)';
        ctx.lineWidth = 0.8;
        for (let i = -2; i <= 2; i++) {
          const lineY = i * (bale.width / 6);
          ctx.beginPath();
          ctx.moveTo(-bale.length / 2 + 2, lineY);
          ctx.lineTo(bale.length / 2 - 2, lineY + 1.5);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    function drawCar(car, isBest, index) {
      const s = 1;
      ctx.save();
      ctx.translate(car.x, car.y);
      ctx.rotate(car.heading);

      const len = config.car.length;
      const wid = config.car.width;

      if (isBest) {
        ctx.shadowColor = 'rgba(255, 211, 77, 0.75)';
        ctx.shadowBlur = 14;
        ctx.fillStyle = COLORS.best;
      } else {
        const hue = (index * 47) % 360;
        ctx.fillStyle = car.alive ? `hsla(${hue}, 38%, 62%, 0.7)` : 'rgba(90, 100, 110, 0.35)';
      }

      ctx.beginPath();
      ctx.moveTo((len / 2) * s, 0);
      ctx.lineTo((-len / 2) * s, (wid / 2) * s);
      ctx.lineTo((-len / 2) * s, (-wid / 2) * s);
      ctx.closePath();
      ctx.fill();

      if (isBest) {
        ctx.strokeStyle = 'rgba(22, 28, 34, 0.9)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    function drawSensors(car, track) {
      if (!car.sensorAngles || !car.sensors) return;
      const range = config.sensors.range;
      ctx.save();
      ctx.translate(car.x, car.y);
      for (let i = 0; i < car.sensorAngles.length; i++) {
        const a = car.heading + car.sensorAngles[i];
        const d = car.sensors[i];
        const hit = d < range - 0.5;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
        ctx.strokeStyle = hit ? 'rgba(86, 214, 168, 0.5)' : 'rgba(86, 214, 168, 0.16)';
        ctx.lineWidth = 1.25;
        ctx.stroke();
        if (hit) {
          ctx.beginPath();
          ctx.arc(Math.cos(a) * d, Math.sin(a) * d, 2.4, 0, TAU);
          ctx.fillStyle = 'rgba(86, 214, 168, 0.85)';
          ctx.fill();
        }
      }
      ctx.restore();
    }

    function drawHud(state) {
      const parts = [];
      if (state.gen != null) parts.push(`GEN ${state.gen + 1}`);
      if (state.alive != null) parts.push(`ALIVE ${state.alive}`);
      if (state.bestLaps) parts.push(`LAPS ${state.bestLaps}`);
      if (state.bestFitness != null) parts.push(`BEST ${Math.round(state.bestFitness)}px`);
      if (state.simTime != null) parts.push(`${state.simTime.toFixed(1)}s`);
      ctx.save();
      ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillStyle = COLORS.hud;
      ctx.fillText(parts.join('   ·   '), cssWidth - 18, 18);
      if (state.everBest != null) {
        ctx.fillStyle = COLORS.hudMuted;
        ctx.fillText(`EVER BEST ${Math.round(state.everBest)}px`, cssWidth - 18, 38);
      }
      ctx.restore();
    }

    function draw(state) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawBackground();

      const track = state && state.track;
      let carsDrawn = 0;

      if (track) {
        setCamera(track, state);
        ctx.save();
        ctx.translate(camera.ox, camera.oy);
        ctx.scale(camera.scale, camera.scale);
        drawTrack(track);

        if (state.cars) {
          const leaderIndex =
            state.leaderIndex != null && state.leaderIndex >= 0
              ? state.leaderIndex
              : state.bestIndex != null
                ? state.bestIndex
                : -1;
          if (leaderIndex >= 0 && state.cars[leaderIndex]) {
            drawSensors(state.cars[leaderIndex], track);
          }
          for (let i = 0; i < state.cars.length; i++) {
            const car = state.cars[i];
            if (!car || car.hidden) continue;
            if (state.onlyBest && i !== leaderIndex) continue;
            drawCar(car, i === leaderIndex, i);
            carsDrawn++;
          }
        }
        ctx.restore();
      } else {
        ctx.fillStyle = COLORS.hud;
        ctx.font = '600 20px "Segoe UI", system-ui, sans-serif';
        ctx.fillText('RACER', 32, 46);
        ctx.fillStyle = COLORS.hudMuted;
        ctx.font = '14px "Segoe UI", system-ui, sans-serif';
        ctx.fillText('building track…', 32, 70);
      }

      drawHud(state || {});
      lastStats = {
        carsDrawn,
        width: cssWidth,
        height: cssHeight,
        scale: camera.scale,
        camera: {
          mode: camera.mode,
          centerX: camera.centerX,
          centerY: camera.centerY,
          scale: camera.scale,
          visibleW: camera.visibleW,
          visibleH: camera.visibleH,
          targetCenterX: camera.targetCenterX,
          targetCenterY: camera.targetCenterY,
          targetScale: camera.targetScale,
          velX: camera.velX,
          velY: camera.velY,
          recenter: camera.recenter,
          panning: camera.panning
        }
      };
      return lastStats;
    }

    resize();
    window.addEventListener('resize', resize);

    return {
      draw,
      resize,
      resetCamera,
      get stats() {
        return lastStats;
      },
      get camera() {
        return camera;
      }
    };
  }

  Racer.createRenderer = createRenderer;
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
