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

  function createNetView(canvas, config) {
    const ctx = canvas.getContext('2d');
    let dpr = 1;
    let width = 0;
    let height = 0;
    let lastKey = 'unset';
    let cachedBrain = null;
    let stats = { nodes: 0, edges: 0, leader: null };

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

      let maxWeight = 1e-6;
      for (const weightLayer of brain.weights) {
        for (const weight of weightLayer) {
          const abs = Math.abs(weight);
          if (abs > maxWeight) maxWeight = abs;
        }
      }

      let edges = 0;
      for (let layerIndex = 1; layerIndex < sizes.length; layerIndex++) {
        const fromCount = sizes[layerIndex - 1];
        const toCount = sizes[layerIndex];
        const weights = brain.weights[layerIndex - 1];
        const x1 = xFor(layerIndex - 1);
        const x2 = xFor(layerIndex);
        for (let to = 0; to < toCount; to++) {
          const y2 = yFor(toCount, to);
          for (let from = 0; from < fromCount; from++) {
            const weight = weights[to * fromCount + from];
            const strength = Math.min(1, Math.abs(weight) / maxWeight);
            const alpha = 0.035 + 0.4 * Math.pow(strength, 1.6);
            if (alpha < 0.02) continue;
            ctx.strokeStyle = rgba(weight >= 0 ? TEAL : POSITIVE, alpha);
            ctx.lineWidth = 0.35 + 1.35 * strength;
            ctx.beginPath();
            ctx.moveTo(x1, yFor(fromCount, from));
            ctx.lineTo(x2, y2);
            ctx.stroke();
            edges++;
          }
        }
      }

      const signedStart = Math.max(0, brain.labels.length - 4);
      const outputActions = [brain.actions.steer, brain.actions.throttle, brain.actions.brake];

      for (let layerIndex = 0; layerIndex < sizes.length; layerIndex++) {
        const values = layers[layerIndex].values;
        const count = sizes[layerIndex];
        const x = xFor(layerIndex);
        const isOutput = layerIndex === sizes.length - 1;
        const radius = isOutput ? 5.5 : layerIndex === 0 ? 2.7 : 3.1;

        for (let nodeIndex = 0; nodeIndex < count; nodeIndex++) {
          const y = yFor(count, nodeIndex);
          let signed = true;
          let value = values[nodeIndex];
          if (layerIndex === 0) {
            signed = nodeIndex >= signedStart;
          } else if (isOutput) {
            signed = nodeIndex === 0;
            value = outputActions[nodeIndex] != null ? outputActions[nodeIndex] : value;
          }

          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fillStyle = activationColor(value, signed);
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = 'rgba(232, 238, 245, 0.38)';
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
        decisionStep: brain.decisionStep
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

    window.addEventListener('resize', resize);

    return {
      draw,
      resize,
      get stats() {
        return stats;
      }
    };
  }

  Racer.createNetView = createNetView;
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
