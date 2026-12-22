(function (Racer) {
  'use strict';

  const { clamp, lerp } = Racer.math;

  const NEUTRAL = [118, 128, 140];
  const POSITIVE = [255, 177, 72];
  const NEGATIVE = [92, 150, 255];
  const TEAL = [86, 214, 168];
  const DIM = [55, 66, 78];

  function rgba(color, alpha) {
    return `rgba(${Math.round(color[0])}, ${Math.round(color[1])}, ${Math.round(color[2])}, ${alpha})`;
  }

  function mix(a, b, t) {
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  }

  function activationColor(value, signed) {
    if (signed) {
      const t = clamp(value, -1, 1);
      const target = t >= 0 ? POSITIVE : NEGATIVE;
      const amount = Math.abs(t);
      return rgba(mix(NEUTRAL, target, amount), 0.35 + 0.65 * amount);
    }
    const t = clamp(value, 0, 1);
    return rgba(mix(DIM, TEAL, 0.25 + 0.75 * t), 0.35 + 0.6 * t);
  }

  function absPercentile(values, p) {
    if (!values.length) return 0;
    const sorted = values.map((value) => Math.abs(value)).sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];
  }

  function createNetView(canvas, config) {
    const ctx = canvas.getContext('2d');
    let dpr = 1;
    let width = 0;
    let height = 0;
    let lastKey = 'unset';
    let cachedBrain = null;
    let stats = { nodes: 0, edges: 0, leader: null };
    let layerScales = [];
    let scaleLeaderKey = '';
    let autoMode = false;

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

    function drawIdle() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      if (width < 20 || height < 20) return;
      ctx.fillStyle = 'rgba(143, 161, 179, 0.65)';
      ctx.font = '12px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('waiting for a leader…', width / 2, height / 2);
      stats = { nodes: 0, edges: 0, leader: null };
    }

    function draw(brain, force) {
      const resized = ensureSize();
      if (resized) force = true;

      if (!brain) {
        if (!force && lastKey === 'idle') return;
        lastKey = 'idle';
        cachedBrain = null;
        drawIdle();
        return;
      }

      const key = `${brain.generation}:${brain.index}:${brain.decisionStep}:${brain.stale ? 1 : 0}`;
      if (!force && key === lastKey) return;
      lastKey = key;
      cachedBrain = brain;

      if (width < 20 || height < 20) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const sizes = brain.sizes;
      const layers = brain.layers;
      const padTop = 18;
      const padBottom = 10;
      const left = 104;
      const right = width - 62;
      const usable = height - padTop - padBottom;
      const xFor = (layerIndex) => left + ((right - left) * layerIndex) / (sizes.length - 1);
      const yFor = (count, nodeIndex) => padTop + (usable * (nodeIndex + 0.5)) / count;

      const identityKey = `${brain.generation}:${brain.index}`;
      if (identityKey !== scaleLeaderKey) {
        scaleLeaderKey = identityKey;
        layerScales = [];
      }

      let maxWeight = 1e-6;
      for (const weightLayer of brain.weights) {
        for (const weight of weightLayer) {
          const abs = Math.abs(weight);
          if (abs > maxWeight) maxWeight = abs;
        }
      }

      const hiddenScales = new Array(sizes.length).fill(1);
      if (autoMode) {
        for (let layerIndex = 1; layerIndex < sizes.length - 1; layerIndex++) {
          const target = clamp(absPercentile(layers[layerIndex].values, 0.9) * 1.35, 0.16, 1.6);
          layerScales[layerIndex] =
            layerScales[layerIndex] == null
              ? target
              : lerp(layerScales[layerIndex], target, 0.25);
          hiddenScales[layerIndex] = layerScales[layerIndex];
        }
      }

      let edges = 0;
      for (let layerIndex = 1; layerIndex < sizes.length; layerIndex++) {
        const fromCount = sizes[layerIndex - 1];
        const toCount = sizes[layerIndex];
        const weights = brain.weights[layerIndex - 1];
        const sources = layers[layerIndex - 1].values;
        const x1 = xFor(layerIndex - 1);
        const x2 = xFor(layerIndex);

        let activityScale = 1;
        if (autoMode) {
          const signals = new Array(fromCount * toCount);
          let slot = 0;
          for (let to = 0; to < toCount; to++) {
            const base = to * fromCount;
            for (let from = 0; from < fromCount; from++) {
              signals[slot++] = Math.abs(weights[base + from] * sources[from]);
            }
          }
          activityScale = clamp(absPercentile(signals, 0.9) * 1.2, 0.02, 20);
        }

        for (let to = 0; to < toCount; to++) {
          const y2 = yFor(toCount, to);
          const base = to * fromCount;
          for (let from = 0; from < fromCount; from++) {
            const weight = weights[base + from];
            const strength = Math.min(1, Math.abs(weight) / maxWeight);
            let alpha;
            let lineWidth;
            let color;

            if (autoMode) {
              const signal = weight * sources[from];
              const activity = Math.pow(clamp(Math.abs(signal) / activityScale, 0, 1), 0.85);
              alpha = 0.02 + 0.62 * activity;
              lineWidth = 0.3 + 0.8 * strength + 1.0 * activity;
              color = signal >= 0 ? TEAL : POSITIVE;
            } else {
              alpha = 0.035 + 0.4 * Math.pow(strength, 1.6);
              lineWidth = 0.35 + 1.35 * strength;
              color = weight >= 0 ? TEAL : POSITIVE;
            }

            ctx.strokeStyle = rgba(color, alpha);
            ctx.lineWidth = lineWidth;
            ctx.beginPath();
            ctx.moveTo(x1, yFor(fromCount, from));
            ctx.lineTo(x2, y2);
            ctx.stroke();
            edges++;
          }
        }
      }

      const signedStart = Math.max(0, brain.labels.length - 4);
      const signedInputs = Array.isArray(brain.inputSigned) ? brain.inputSigned : null;
      const outputActions = [brain.actions.steer, brain.actions.throttle, brain.actions.brake];

      for (let layerIndex = 0; layerIndex < sizes.length; layerIndex++) {
        const values = layers[layerIndex].values;
        const count = sizes[layerIndex];
        const x = xFor(layerIndex);
        const isOutput = layerIndex === sizes.length - 1;
        const baseRadius = isOutput ? 5.5 : layerIndex === 0 ? 2.7 : 3.1;
        const growth = isOutput ? 2.0 : layerIndex === 0 ? 0.9 : 2.0;

        for (let nodeIndex = 0; nodeIndex < count; nodeIndex++) {
          const y = yFor(count, nodeIndex);
          const rawValue = values[nodeIndex];
          let signed = true;
          let norm;

          if (layerIndex === 0) {
            signed = signedInputs ? !!signedInputs[nodeIndex] : nodeIndex >= signedStart;
            norm = signed ? clamp(rawValue, -1, 1) : clamp(rawValue, 0, 1);
          } else if (isOutput) {
            const action = outputActions[nodeIndex] != null ? outputActions[nodeIndex] : rawValue;
            signed = nodeIndex === 0;
            norm = signed ? clamp(action, -1, 1) : clamp(action, 0, 1);
          } else {
            norm = clamp(rawValue / hiddenScales[layerIndex], -1, 1);
          }

          const radius = autoMode ? baseRadius + growth * Math.abs(norm) : baseRadius;
          if (autoMode) {
            const glowColor = signed ? (norm >= 0 ? POSITIVE : NEGATIVE) : TEAL;
            const glowAlpha = 0.04 + 0.14 * Math.abs(norm);
            ctx.beginPath();
            ctx.arc(x, y, radius + 2.2 + 1.6 * Math.abs(norm), 0, Math.PI * 2);
            ctx.fillStyle = rgba(glowColor, glowAlpha);
            ctx.fill();
          }

          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fillStyle = activationColor(norm, signed);
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = rgba([232, 238, 245], 0.28 + 0.4 * Math.abs(norm));
          ctx.stroke();
        }
      }

      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.font = '7px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(143, 161, 179, 0.6)';
      for (let layerIndex = 0; layerIndex < sizes.length; layerIndex++) {
        const x = xFor(layerIndex);
        const caption = layerIndex === 0 ? `IN ${sizes[0]}` : isOutputLayer(layerIndex, sizes) ? `OUT ${sizes[layerIndex]}` : `H${layerIndex} ${sizes[layerIndex]}`;
        ctx.fillText(caption, x, 9);
      }

      ctx.textAlign = 'left';
      ctx.font = '8.5px "Segoe UI", system-ui, sans-serif';
      for (let nodeIndex = 0; nodeIndex < sizes[0]; nodeIndex++) {
        const label = brain.labels[nodeIndex] || `i${nodeIndex}`;
        const value = layers[0].values[nodeIndex];
        const y = yFor(sizes[0], nodeIndex);
        ctx.fillStyle = 'rgba(143, 161, 179, 0.7)';
        ctx.fillText(label, 6, y);
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(232, 238, 245, 0.85)';
        ctx.fillText(value.toFixed(2), 100, y);
        ctx.textAlign = 'left';
      }

      ctx.textAlign = 'left';
      ctx.font = '7px "Segoe UI", system-ui, sans-serif';
      const outCount = sizes[sizes.length - 1];
      const outNames = ['STEER', 'GAS', 'BRAKE'];
      const outX = right + 10;
      for (let nodeIndex = 0; nodeIndex < outCount; nodeIndex++) {
        const y = yFor(outCount, nodeIndex);
        ctx.fillStyle = 'rgba(143, 161, 179, 0.75)';
        ctx.fillText(outNames[nodeIndex] || `o${nodeIndex}`, outX, y - 6);
        ctx.font = '600 9px "Segoe UI", system-ui, sans-serif';
        ctx.fillStyle = 'rgba(232, 238, 245, 0.95)';
        ctx.fillText(formatSigned(outputActions[nodeIndex]), outX, y + 6);
        ctx.font = '7px "Segoe UI", system-ui, sans-serif';
      }

      stats = {
        nodes: sizes.reduce((sum, size) => sum + size, 0),
        edges,
        leader: brain.index,
        generation: brain.generation,
        decisionStep: brain.decisionStep,
        auto: autoMode,
        hiddenGain: Array.from(hiddenScales)
      };
    }

    function isOutputLayer(layerIndex, sizes) {
      return layerIndex === sizes.length - 1;
    }

    function formatSigned(value) {
      const rounded = Math.abs(value) < 0.005 ? 0 : value;
      return `${rounded >= 0 ? '+' : ''}${rounded.toFixed(2)}`;
    }

    function resize() {
      if (ensureSize()) draw(cachedBrain, true);
    }

    function setAuto(value) {
      const next = !!value;
      if (next === autoMode) return;
      autoMode = next;
      draw(cachedBrain, true);
    }

    window.addEventListener('resize', resize);

    return {
      draw,
      resize,
      setAuto,
      get auto() {
        return autoMode;
      },
      get stats() {
        return stats;
      }
    };
  }

  Racer.createNetView = createNetView;
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
