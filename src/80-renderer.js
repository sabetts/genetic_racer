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
    hud: 'rgba(232, 238, 245, 0.85)',
    hudMuted: 'rgba(143, 161, 179, 0.8)'
  };

  const viewGeometry = {
    visualBounds(track, edgeWidth) {
      const bounds = track.bounds;
      const margin = Math.max(0, edgeWidth || 0) / 2;
      return {
        minX: bounds.minX - margin,
        minY: bounds.minY - margin,
        maxX: bounds.maxX + margin,
        maxY: bounds.maxY + margin
      };
    },

    rotatedSize(bounds, rotation) {
      const bw = bounds.maxX - bounds.minX;
      const bh = bounds.maxY - bounds.minY;
      const c = Math.abs(Math.cos(rotation || 0));
      const s = Math.abs(Math.sin(rotation || 0));
      return { width: bw * c + bh * s, height: bw * s + bh * c };
    },

    coverScale(bounds, width, height, rotation) {
      const size = viewGeometry.rotatedSize(bounds, rotation);
      return Math.max(width / Math.max(1, size.width), height / Math.max(1, size.height));
    },

    insets(insets) {
      const read = (key) => {
        const value = insets && insets[key];
        return Number.isFinite(value) && value > 0 ? value : 0;
      };
      return {
        top: read('top'),
        right: read('right'),
        bottom: read('bottom'),
        left: read('left')
      };
    },

    fitScale(bounds, width, height, padding, rotation, insets) {
      const size = viewGeometry.rotatedSize(bounds, rotation);
      const extra = viewGeometry.insets(insets);
      return Math.min(
        (width - padding * 2 - extra.left - extra.right) / Math.max(1, size.width),
        (height - padding * 2 - extra.top - extra.bottom) / Math.max(1, size.height)
      );
    },

    fitFrame(bounds, width, height, padding, rotation, insets) {
      const extra = viewGeometry.insets(insets);
      const availableW = Math.max(1, width - padding * 2 - extra.left - extra.right);
      const availableH = Math.max(1, height - padding * 2 - extra.top - extra.bottom);
      const size = viewGeometry.rotatedSize(bounds, rotation);
      const scale = Math.max(
        0.0001,
        Math.min(
          availableW / Math.max(1, size.width),
          availableH / Math.max(1, size.height)
        )
      );
      const safeCenterX = padding + extra.left + availableW / 2;
      const safeCenterY = padding + extra.top + availableH / 2;
      const offsetX = (safeCenterX - width / 2) / scale;
      const offsetY = (safeCenterY - height / 2) / scale;
      const cos = Math.cos(rotation || 0);
      const sin = Math.sin(rotation || 0);
      const worldOffsetX = offsetX * cos + offsetY * sin;
      const worldOffsetY = -offsetX * sin + offsetY * cos;
      return {
        scale,
        centerX: (bounds.minX + bounds.maxX) / 2 - worldOffsetX,
        centerY: (bounds.minY + bounds.maxY) / 2 - worldOffsetY
      };
    },

    signedQuarterTurn(startHeading, width, height) {
      const hx = Math.cos(startHeading);
      const hy = Math.sin(startHeading);
      const portrait = height >= width;
      const plusScore = portrait ? -hx : -hy;
      const minusScore = portrait ? hx : hy;
      return plusScore >= minusScore ? Math.PI / 2 : -Math.PI / 2;
    },

    chooseRotation(bounds, width, height, padding, startHeading, previous, sameTrack) {
      const scale0 = viewGeometry.fitScale(bounds, width, height, padding, 0);
      const scale90 = viewGeometry.fitScale(bounds, width, height, padding, Math.PI / 2);
      const wasRotated =
        sameTrack === true && Math.abs(Math.abs(previous || 0) - Math.PI / 2) < 0.01;
      const rotate = wasRotated ? !(scale0 > scale90 * 1.06) : scale90 > scale0 * 1.06;
      return rotate
        ? viewGeometry.signedQuarterTurn(startHeading || 0, width, height)
        : 0;
    },

    projectPoint(x, y, camera) {
      const dx = x - camera.centerX;
      const dy = y - camera.centerY;
      const cos = Math.cos(camera.rotation || 0);
      const sin = Math.sin(camera.rotation || 0);
      const rx = dx * cos - dy * sin;
      const ry = dx * sin + dy * cos;
      return {
        x: camera.viewX + camera.viewW / 2 + rx * camera.scale,
        y: camera.viewY + camera.viewH / 2 + ry * camera.scale
      };
    },

    projectBounds(bounds, camera) {
      const xs = [bounds.minX, bounds.maxX];
      const ys = [bounds.minY, bounds.maxY];
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const x of xs) {
        for (const y of ys) {
          const p = viewGeometry.projectPoint(x, y, camera);
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
      }
      return { minX, minY, maxX, maxY };
    },

    centerLimits(bounds, scale, width, height, rotation) {
      const safeScale = Math.max(0.0001, scale);
      const cos = Math.abs(Math.cos(rotation || 0));
      const sin = Math.abs(Math.sin(rotation || 0));
      const screenHalfW = width / (2 * safeScale);
      const screenHalfH = height / (2 * safeScale);
      const halfWorldX = cos * screenHalfW + sin * screenHalfH;
      const halfWorldY = sin * screenHalfW + cos * screenHalfH;
      const axis = (min, max, half) => {
        const low = min + half;
        const high = max - half;
        if (low <= high) return { min: low, max: high };
        const center = (min + max) / 2;
        return { min: center, max: center };
      };
      return {
        x: axis(bounds.minX, bounds.maxX, halfWorldX),
        y: axis(bounds.minY, bounds.maxY, halfWorldY)
      };
    },

    clampCenter(x, y, bounds, scale, width, height, rotation) {
      const limits = viewGeometry.centerLimits(bounds, scale, width, height, rotation);
      return {
        x: clamp(x, limits.x.min, limits.x.max),
        y: clamp(y, limits.y.min, limits.y.max)
      };
    }
  };

  function createSkidMarks(config) {
    const cc = config.car;
    const frontAxle = cc.wheelBase * 0.4;
    const rearAxle = cc.wheelBase - frontAxle;
    const tireWidth = Math.max(2.5, cc.width * 0.22);
    const tireY = Math.max(0, cc.width / 2 - tireWidth / 2 - 1.2);
    const threshold = config.render.skidThreshold != null ? config.render.skidThreshold : 0.1;
    const minSpeed = config.render.skidMinSpeed != null ? config.render.skidMinSpeed : 65;
    const minLateral = config.render.skidMinLateral != null ? config.render.skidMinLateral : 12;
    const fadeSeconds = config.render.skidFadeSeconds || 8;
    const maxSegments = config.render.skidMaxSegments || 2000;
    const maxJump = Math.max(cc.length * 2.5, 60);
    const maxAlpha = 0.72;
    const alphaLevels = 12;
    const widthLevels = 2;
    const minDrawAlpha = 0.012;
    const minWidth = tireWidth * 0.9;
    const maxWidth = tireWidth * 1.15;
    const widthSpan = Math.max(1e-6, maxWidth - minWidth);
    const alphaStyles = [];
    for (let i = 0; i < alphaLevels; i++) {
      const alpha = ((i + 0.5) / alphaLevels) * maxAlpha;
      alphaStyles.push(`rgba(6, 8, 11, ${alpha.toFixed(3)})`);
    }
    const bucketWidths = [];
    for (let i = 0; i < widthLevels; i++) {
      bucketWidths.push(minWidth + widthSpan * ((i + 0.5) / widthLevels));
    }
    const buckets = [];
    for (let i = 0; i < alphaLevels * widthLevels; i++) buckets.push([]);
    const segments = [];
    const previous = new Map();
    let currentTrack = null;
    let currentRunToken = null;

    function reset() {
      segments.length = 0;
      previous.clear();
    }

    function clampContact(point, track, car) {
      if (
        !track ||
        typeof track.nearest !== 'function' ||
        !track.normalX ||
        !track.normalY
      ) {
        return point;
      }
      const near = track.nearest(point.x, point.y, car.lastIndex);
      if (!near || !(near.halfWidth > 0)) return point;
      const limit = Math.max(0, near.halfWidth - 0.5);
      if (Math.abs(near.lateral) <= limit) return point;
      const nx = track.normalX[near.index];
      const ny = track.normalY[near.index];
      if (!Number.isFinite(nx) || !Number.isFinite(ny)) return point;
      const delta = near.lateral - Math.sign(near.lateral) * limit;
      return { x: point.x - nx * delta, y: point.y - ny * delta };
    }

    function contacts(car, track) {
      const cos = Math.cos(car.heading);
      const sin = Math.sin(car.heading);
      const point = (side) => {
        const localY = side * tireY;
        return {
          x: car.x + cos * frontAxle - sin * localY,
          y: car.y + sin * frontAxle + cos * localY
        };
      };
      return {
        left: clampContact(point(-1), track, car),
        right: clampContact(point(1), track, car)
      };
    }

    function update(state) {
      if (!state) return;
      const track = state.track || null;
      const token = state.runToken != null ? state.runToken : null;
      if (track !== currentTrack || (token !== null && token !== currentRunToken)) {
        reset();
        currentTrack = track;
        currentRunToken = token;
      }

      const dt = Math.max(0, state.dtSim || 0);
      if (dt > 0 && segments.length) {
        let write = 0;
        for (let i = 0; i < segments.length; i++) {
          const seg = segments[i];
          seg.age += dt;
          if (seg.age < seg.life) {
            segments[write++] = seg;
          }
        }
        segments.length = write;
      }

      const cars = state.cars;
      if (!cars) return;
      for (let i = 0; i < cars.length; i++) {
        const car = cars[i];
        if (!car || !car.alive || car.finished || car.hidden) {
          if (car) previous.delete(car);
          continue;
        }
        const bodySlip = Math.abs(car.slipAngle || 0);
        const slip = Math.max(
          bodySlip,
          Math.abs(car.frontSlip || 0),
          Math.abs(car.rearSlip || 0)
        );
        const vx = car.vx || 0;
        const vy = car.vy || 0;
        const yawRate = car.yawRate || 0;
        const speed = Math.hypot(vx, vy);
        const lateralSpeed = Math.max(
          Math.abs(vy),
          Math.abs(vy + frontAxle * yawRate),
          Math.abs(vy - rearAxle * yawRate)
        );
        const locked = clamp(car.locked || 0, 0, 1);
        const goodSlip =
          slip > threshold && speed >= minSpeed && lateralSpeed >= minLateral;
        const lockedSkid = locked > 0.15 && speed >= 25;
        if (!goodSlip && !lockedSkid) {
          previous.delete(car);
          continue;
        }
        const intensity = Math.max(
          clamp((slip - threshold) / 0.3, 0, 1),
          locked * 0.85
        );
        const current = contacts(car, track);
        const old = previous.get(car);
        previous.set(car, current);
        if (!old) continue;
        const dx = current.left.x - old.left.x;
        const dy = current.left.y - old.left.y;
        if (Math.hypot(dx, dy) > maxJump) continue;
        const width = tireWidth * (0.9 + intensity * 0.25);
        const alpha = 0.22 + intensity * 0.5;
        const life = fadeSeconds * (0.7 + intensity * 0.3);
        for (const side of ['left', 'right']) {
          const a = old[side];
          const b = current[side];
          if (Math.hypot(b.x - a.x, b.y - a.y) < 0.05) continue;
          segments.push({
            x1: a.x,
            y1: a.y,
            x2: b.x,
            y2: b.y,
            width,
            alpha,
            age: 0,
            life
          });
        }
      }
      if (segments.length > maxSegments) {
        const drop = segments.length - maxSegments;
        segments.copyWithin(0, drop);
        segments.length = maxSegments;
      }
    }

    function draw(ctx, camera) {
      if (!segments.length) return;
      let cullX = 0;
      let cullY = 0;
      let cullR2 = Infinity;
      if (camera && camera.scale > 0 && camera.viewW > 0 && camera.viewH > 0) {
        const radius =
          Math.hypot(camera.viewW, camera.viewH) / (2 * camera.scale) + 24;
        cullX = camera.centerX;
        cullY = camera.centerY;
        cullR2 = radius * radius;
      }
      for (let i = 0; i < buckets.length; i++) buckets[i].length = 0;
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        const remaining = 1 - seg.age / seg.life;
        if (remaining <= 0) continue;
        const alpha = seg.alpha * Math.min(1, remaining * 1.6);
        if (alpha < minDrawAlpha) continue;
        if (cullR2 !== Infinity) {
          const dx1 = seg.x1 - cullX;
          const dy1 = seg.y1 - cullY;
          if (dx1 * dx1 + dy1 * dy1 > cullR2) {
            const dx2 = seg.x2 - cullX;
            const dy2 = seg.y2 - cullY;
            if (dx2 * dx2 + dy2 * dy2 > cullR2) continue;
          }
        }
        const alphaIndex = Math.min(
          alphaLevels - 1,
          Math.floor((alpha / maxAlpha) * alphaLevels)
        );
        const widthIndex = Math.min(
          widthLevels - 1,
          Math.max(0, Math.floor(((seg.width - minWidth) / widthSpan) * widthLevels))
        );
        buckets[widthIndex * alphaLevels + alphaIndex].push(seg);
      }
      ctx.save();
      ctx.lineCap = 'round';
      for (let b = 0; b < buckets.length; b++) {
        const list = buckets[b];
        if (!list.length) continue;
        const alphaIndex = b % alphaLevels;
        const widthIndex = (b - alphaIndex) / alphaLevels;
        ctx.strokeStyle = alphaStyles[alphaIndex];
        ctx.lineWidth = bucketWidths[widthIndex];
        ctx.beginPath();
        for (let i = 0; i < list.length; i++) {
          const seg = list[i];
          ctx.moveTo(seg.x1, seg.y1);
          ctx.lineTo(seg.x2, seg.y2);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    return {
      update,
      draw,
      reset,
      count: () => segments.length,
      segments: () => segments
    };
  }

  function createRenderer(canvas, config) {
    const ctx = canvas.getContext('2d', { alpha: false });
    const hudPanel = typeof document !== 'undefined' ? document.getElementById('hud') : null;
    const controlsPanel = typeof document !== 'undefined' ? document.getElementById('controls') : null;
    const compactMedia =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(max-width: 860px), (pointer: coarse) and (max-width: 1366px)')
        : null;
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
      runToken: -1,
      rotation: 0,
      viewX: 0,
      viewY: 0,
      viewW: 0,
      viewH: 0,
      padding: 0,
      fitInsets: { top: 0, right: 0, bottom: 0, left: 0 },
      track: null
    };
    let lastStats = { carsDrawn: 0, width: 0, height: 0, scale: 1 };
    const skidMarks = createSkidMarks(config);

    function resize() {
      dpr = Math.max(1, Math.min(2.5, window.devicePixelRatio || 1));
      cssWidth = canvas.clientWidth || window.innerWidth;
      cssHeight = canvas.clientHeight || window.innerHeight;
      canvas.width = Math.max(1, Math.round(cssWidth * dpr));
      canvas.height = Math.max(1, Math.round(cssHeight * dpr));
    }

    function fitPadding() {
      const compact = compactMedia ? compactMedia.matches : cssWidth <= 860 || cssHeight <= 500;
      const base = compact ? config.render.compactPadding : config.render.padding;
      return Math.max(6, Math.min(base, Math.min(cssWidth, cssHeight) * 0.08));
    }

    function desktopFitInsets() {
      if (!controlsPanel || !controlsPanel.getBoundingClientRect) {
        return { top: 0, right: 0, bottom: 0, left: 0 };
      }
      const compact = compactMedia ? compactMedia.matches : cssWidth <= 860 || cssHeight <= 500;
      if (compact || controlsPanel.offsetParent === null) {
        return { top: 0, right: 0, bottom: 0, left: 0, _measured: false };
      }
      const rect = controlsPanel.getBoundingClientRect();
      if (!(rect.width > 0) || !(rect.height > 0)) {
        return { top: 0, right: 0, bottom: 0, left: 0, _measured: false };
      }
      const canvasRect = canvas.getBoundingClientRect();
      const controlsTop = rect.top - canvasRect.top;
      if (!(controlsTop > 0) || controlsTop >= cssHeight) {
        return { top: 0, right: 0, bottom: 0, left: 0, _measured: false };
      }
      const gap =
        config.render.fitDockGap != null ? Math.max(0, config.render.fitDockGap) : 8;
      const padding = fitPadding();
      const extraBottom = Math.max(0, cssHeight - (controlsTop - gap) - padding);
      const maxExtra = Math.max(0, cssHeight - padding * 2 - 96);
      const bottom = Math.min(extraBottom, maxExtra);
      return {
        top: 0,
        right: 0,
        bottom: Math.round(bottom * 1000) / 1000,
        left: 0,
        _measured: true
      };
    }

    function fitTarget(track, bounds, rotation, padding, insets) {
      const frame = viewGeometry.fitFrame(
        bounds,
        cssWidth,
        cssHeight,
        padding,
        rotation,
        insets
      );
      return { mode: 'fit', centerX: frame.centerX, centerY: frame.centerY, scale: frame.scale };
    }

    function followCenter(x, y, scale, bounds, rotation, padding) {
      const center = viewGeometry.clampCenter(
        x,
        y,
        bounds,
        scale,
        Math.max(1, cssWidth - padding * 2),
        Math.max(1, cssHeight - padding * 2),
        rotation
      );
      return {
        mode: 'follow',
        centerX: center.x,
        centerY: center.y,
        scale
      };
    }

    function cameraFollowZoom(state) {
      const maxZoom =
        config.render.cameraFollowMaxZoom != null ? config.render.cameraFollowMaxZoom : 4;
      return clamp(state && state.cameraZoom != null ? state.cameraZoom : 1, 1, maxZoom);
    }

    function followTarget(track, state, layoutChanged, bounds, rotation, padding) {
      const leaderIndex =
        state.leaderIndex != null && state.leaderIndex >= 0
          ? state.leaderIndex
          : state.bestIndex;
      const car = state.cars && leaderIndex >= 0 ? state.cars[leaderIndex] : null;
      const span = track.cameraSpan || 700;
      const baseScale = Math.min(cssWidth, cssHeight) / span;
      const coverScale =
        viewGeometry.coverScale(
          bounds,
          Math.max(1, cssWidth - padding * 2),
          Math.max(1, cssHeight - padding * 2),
          rotation
        ) * 1.005;
      const scale = Math.max(baseScale, coverScale) * cameraFollowZoom(state);
      const fraction =
        config.render.cameraFollowLookAheadFraction != null
          ? config.render.cameraFollowLookAheadFraction
          : 0.16;
      const maxLook = (Math.min(cssWidth, cssHeight) * fraction) / scale;

      if (!car) {
        if (!layoutChanged && camera.initialized && camera.mode === 'follow') {
          return {
            mode: 'follow',
            centerX: camera.targetCenterX,
            centerY: camera.targetCenterY,
            scale: camera.targetScale
          };
        }
        const look = Math.min(config.render.cameraLookAhead, maxLook);
        return followCenter(
          track.startX + Math.cos(track.startHeading) * look,
          track.startY + Math.sin(track.startHeading) * look,
          scale,
          bounds,
          rotation,
          padding
        );
      }

      const look = Math.min(
        config.render.cameraLookAhead * 0.55 + car.speed * 0.28,
        maxLook
      );
      return followCenter(
        car.x + Math.cos(car.heading) * look,
        car.y + Math.sin(car.heading) * look,
        scale,
        bounds,
        rotation,
        padding
      );
    }

    function updateCameraTransform() {
      const viewCx = camera.viewX + camera.viewW / 2;
      const viewCy = camera.viewY + camera.viewH / 2;
      camera.ox = viewCx - camera.centerX * camera.scale;
      camera.oy = viewCy - camera.centerY * camera.scale;
      const quarterTurn = Math.abs(Math.abs(camera.rotation) - Math.PI / 2) < 0.01;
      if (quarterTurn) {
        camera.visibleW = camera.viewH / camera.scale;
        camera.visibleH = camera.viewW / camera.scale;
      } else {
        camera.visibleW = camera.viewW / camera.scale;
        camera.visibleH = camera.viewH / camera.scale;
      }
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
      const bounds = viewGeometry.visualBounds(track, config.render.trackEdgeWidth);
      const padding = fitPadding();
      const rotation = viewGeometry.chooseRotation(
        bounds,
        cssWidth,
        cssHeight,
        padding,
        track.startHeading,
        camera.rotation,
        camera.track === track
      );
      const measuredInsets =
        mode === 'fit' ? desktopFitInsets() : { top: 0, right: 0, bottom: 0, left: 0 };
      const insets = measuredInsets;
      const previousInsets = camera.fitInsets || { top: 0, right: 0, bottom: 0, left: 0 };
      const insetsChanged =
        mode === 'fit' &&
        camera.mode === 'fit' &&
        (Math.abs((previousInsets.bottom || 0) - insets.bottom) > 0.01 ||
          Math.abs((previousInsets.top || 0) - insets.top) > 0.01 ||
          Math.abs((previousInsets.left || 0) - insets.left) > 0.01 ||
          Math.abs((previousInsets.right || 0) - insets.right) > 0.01);
      const layoutChanged =
        camera.track !== track ||
        Math.abs(camera.viewW - cssWidth) > 0.01 ||
        Math.abs(camera.viewH - cssHeight) > 0.01 ||
        Math.abs(camera.rotation - rotation) > 0.0001 ||
        insetsChanged;
      camera.track = track;
      camera.viewX = 0;
      camera.viewY = 0;
      camera.viewW = cssWidth;
      camera.viewH = cssHeight;
      camera.padding = padding;
      camera.rotation = rotation;
      if (mode === 'fit') {
        camera.fitInsets = {
          top: insets.top,
          right: insets.right,
          bottom: insets.bottom,
          left: insets.left
        };
      }
      const target =
        mode === 'fit'
          ? fitTarget(track, bounds, rotation, padding, camera.fitInsets)
          : followTarget(track, state, layoutChanged, bounds, rotation, padding);

      if (state.runToken != null && state.runToken !== camera.runToken) {
        camera.runToken = state.runToken;
        if (camera.initialized && mode === 'follow') {
          camera.recenter = config.render.cameraResetSeconds;
        }
      }

      const snap = !!state.snapCamera || !camera.initialized || layoutChanged;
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
          const zoom = cameraFollowZoom(state);
          smoothTime /= 1 + (zoom - 1) * 2.5;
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

      if (mode === 'follow') {
        const clamped = viewGeometry.clampCenter(
          camera.centerX,
          camera.centerY,
          bounds,
          camera.scale,
          Math.max(1, camera.viewW - padding * 2),
          Math.max(1, camera.viewH - padding * 2),
          camera.rotation
        );
        if (Math.abs(clamped.x - camera.centerX) > 1e-9) {
          camera.centerX = clamped.x;
          camera.velX = 0;
        }
        if (Math.abs(clamped.y - camera.centerY) > 1e-9) {
          camera.centerY = clamped.y;
          camera.velY = 0;
        }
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
      ctx.setLineDash([14, 16]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLORS.centerline;
      ctx.beginPath();
      ctx.moveTo(track.cx[0], track.cy[0]);
      for (let i = 1; i < track.count; i++) ctx.lineTo(track.cx[i], track.cy[i]);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      const edgeWidth = config.render.trackEdgeWidth || 8;
      strokeLoop(track.wallLoops[0], edgeWidth, COLORS.curbLight);
      strokeLoop(track.wallLoops[1], edgeWidth, COLORS.curbLight);
      ctx.save();
      ctx.setLineDash([16, 16]);
      ctx.lineWidth = edgeWidth;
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
      const frontAxle = config.car.wheelBase * 0.4;
      const tireLength = Math.max(5, len * 0.28);
      const tireWidth = Math.max(2.5, wid * 0.22);

      const hue = (index * 47) % 360;
      ctx.fillStyle = car.alive ? `hsla(${hue}, 38%, 62%, 0.7)` : 'rgba(90, 100, 110, 0.35)';
      if (isBest) {
        ctx.shadowColor = 'rgba(255, 211, 77, 0.75)';
        ctx.shadowBlur = 14;
      }

      ctx.fillRect((-len / 2) * s, (-wid / 2) * s, len * s, wid * s);

      if (isBest) {
        ctx.strokeStyle = 'rgba(22, 28, 34, 0.9)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect((-len / 2) * s, (-wid / 2) * s, len * s, wid * s);
      }

      ctx.shadowBlur = 0;
      ctx.fillStyle = car.alive ? '#10161d' : 'rgba(58, 66, 75, 0.5)';
      const tireY = Math.max(0, wid / 2 - tireWidth / 2 - 1.2) * s;
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(frontAxle * s, side * tireY);
        ctx.rotate(car.steer || 0);
        ctx.fillRect((-tireLength / 2) * s, (-tireWidth / 2) * s, tireLength * s, tireWidth * s);
        ctx.restore();
      }
      ctx.restore();
    }

    function drawSensors(car, track) {
      if (!car.sensorAngles || !car.sensors) return;
      const range = config.sensors.range;
      ctx.save();
      ctx.translate(car.x, car.y);
      for (let i = 0; i < car.sensorAngles.length; i++) {
        if (Racer.nn && Racer.nn.rayEnabled && !Racer.nn.rayEnabled(config, i)) continue;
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
        ctx.fillText(`BEST EVER ${Math.round(state.everBest)}px`, cssWidth - 18, 38);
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
        ctx.translate(camera.viewX + camera.viewW / 2, camera.viewY + camera.viewH / 2);
        ctx.rotate(camera.rotation);
        ctx.scale(camera.scale, camera.scale);
        ctx.translate(-camera.centerX, -camera.centerY);
        drawTrack(track);
        skidMarks.update(state);
        if (skidMarks.count()) skidMarks.draw(ctx, camera);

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

      if (!hudPanel || hudPanel.offsetParent === null) drawHud(state || {});
      const framing = track
        ? viewGeometry.projectBounds(
            viewGeometry.visualBounds(track, config.render.trackEdgeWidth),
            camera
          )
        : null;
      lastStats = {
        carsDrawn,
        skidSegments: skidMarks.count(),
        width: cssWidth,
        height: cssHeight,
        scale: camera.scale,
        framing,
        camera: {
          mode: camera.mode,
          zoom: cameraFollowZoom(state || {}),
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
          panning: camera.panning,
          rotation: camera.rotation,
          viewX: camera.viewX,
          viewY: camera.viewY,
          viewW: camera.viewW,
          viewH: camera.viewH,
          padding: camera.padding,
          insets: {
            top: camera.fitInsets.top,
            right: camera.fitInsets.right,
            bottom: camera.fitInsets.bottom,
            left: camera.fitInsets.left
          }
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
      project(x, y) {
        return viewGeometry.projectPoint(x, y, camera);
      },
      get stats() {
        return lastStats;
      },
      get camera() {
        return camera;
      }
    };
  }

  Racer.viewGeometry = viewGeometry;
  Racer.createSkidMarks = createSkidMarks;
  Racer.createRenderer = createRenderer;
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
