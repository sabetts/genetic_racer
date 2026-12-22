(function (Racer) {
  'use strict';

  const { clamp, sigmoid, gaussian } = Racer.math;

  const EXTRA_INPUTS = 5;
  const OUTPUTS = 3;
  const HIDDEN_ACTIVATIONS = {
    tanh: Math.tanh,
    relu: (value) => (value > 0 ? value : 0),
    sigmoid: (value) => 1 / (1 + Math.exp(-clamp(value, -30, 30))),
    sin: Math.sin
  };

  function inputsConfig(config) {
    return (config.nn && config.nn.inputs) || {};
  }

  function rayEnabled(config, index) {
    const rays = inputsConfig(config).rays;
    if (rays == null) return true;
    if (Array.isArray(rays)) return rays[index] !== false;
    return rays !== false;
  }

  function featureEnabled(config, key) {
    return inputsConfig(config)[key] !== false;
  }

  function formatAngle(angle) {
    return `${angle > 0 ? '+' : ''}${angle}\u00b0`;
  }

  function inputSpecs(config) {
    const angles = config.sensors.anglesDeg;
    const specs = [];
    for (let i = 0; i < angles.length; i++) {
      if (!rayEnabled(config, i)) continue;
      specs.push({
        key: `ray:${i}`,
        label: formatAngle(angles[i]),
        signed: false,
        kind: 'ray',
        index: i
      });
    }
    if (featureEnabled(config, 'speed')) {
      specs.push({ key: 'speed', label: 'speed', signed: false, kind: 'speed' });
    }
    if (featureEnabled(config, 'heading')) {
      specs.push({ key: 'sin', label: 'sin', signed: true, kind: 'sin' });
      specs.push({ key: 'cos', label: 'cos', signed: true, kind: 'cos' });
    }
    if (featureEnabled(config, 'lateral')) {
      specs.push({ key: 'lateral', label: 'lateral', signed: true, kind: 'lateral' });
    }
    if (featureEnabled(config, 'steer')) {
      specs.push({ key: 'steer', label: 'steer', signed: true, kind: 'steer' });
    }
    return specs;
  }

  function inputSize(config) {
    return inputSpecs(config).length;
  }

  function layerSizes(config) {
    return [inputSize(config)].concat(config.nn.hidden, [OUTPUTS]);
  }

  function genomeLength(sizes) {
    let n = 0;
    for (let i = 1; i < sizes.length; i++) {
      n += sizes[i - 1] * sizes[i] + sizes[i];
    }
    return n;
  }

  function randomGenome(sizes, rng, scale) {
    const genome = new Float32Array(genomeLength(sizes));
    let offset = 0;
    for (let i = 1; i < sizes.length; i++) {
      const inSize = sizes[i - 1];
      const outSize = sizes[i];
      const fanScale = (scale || 1) / Math.sqrt(Math.max(1, inSize));
      const wCount = inSize * outSize;
      for (let w = 0; w < wCount; w++) {
        genome[offset++] = gaussian(rng) * fanScale;
      }
      for (let b = 0; b < outSize; b++) {
        genome[offset++] = gaussian(rng) * fanScale * 0.5;
      }
    }
    const outBias = genome.length - OUTPUTS;
    genome[outBias] = 0;
    genome[outBias + 1] = 1.8;
    genome[outBias + 2] = -1.8;
    return genome;
  }

  function buildNet(sizes, genome) {
    const layers = [];
    let offset = 0;
    for (let i = 1; i < sizes.length; i++) {
      const inSize = sizes[i - 1];
      const outSize = sizes[i];
      const wCount = inSize * outSize;
      layers.push({
        inSize,
        outSize,
        W: genome.subarray(offset, offset + wCount),
        B: genome.subarray(offset + wCount, offset + wCount + outSize)
      });
      offset += wCount + outSize;
    }
    return {
      sizes,
      layers,
      acts: sizes.map((size) => new Float32Array(size)),
      genome
    };
  }

  function activationFn(option) {
    if (typeof option === 'string') return HIDDEN_ACTIVATIONS[option] || Math.tanh;
    if (option && option.nn) {
      return HIDDEN_ACTIVATIONS[option.nn.hiddenActivation] || Math.tanh;
    }
    return Math.tanh;
  }

  function forward(net, input, activation) {
    let prev = input;
    const act = activationFn(activation);
    const layers = net.layers;
    for (let l = 0; l < layers.length; l++) {
      const layer = layers[l];
      const dst = net.acts[l + 1];
      const W = layer.W;
      const B = layer.B;
      const inSize = layer.inSize;
      const isOutput = l === layers.length - 1;
      for (let o = 0; o < layer.outSize; o++) {
        let sum = B[o];
        const base = o * inSize;
        for (let i = 0; i < inSize; i++) {
          sum += W[base + i] * prev[i];
        }
        dst[o] = isOutput ? sum : act(sum);
      }
      prev = dst;
    }
    return prev;
  }

  function buildInputs(car, track, config, out) {
    const range = config.sensors.range;
    const sensorCount = car.sensors ? car.sensors.length : config.sensors.anglesDeg.length;
    let k = 0;
    for (let i = 0; i < sensorCount; i++) {
      if (!rayEnabled(config, i)) continue;
      out[k++] = clamp(car.sensors[i] / range, 0, 1);
    }
    if (featureEnabled(config, 'speed')) {
      out[k++] = clamp(car.speed / config.car.maxSpeed, 0, 1.2);
    }
    if (featureEnabled(config, 'heading')) {
      const i = car.lastIndex;
      const trackAngle = Math.atan2(track.tangentY[i], track.tangentX[i]);
      const err = Racer.math.normalizeAngle(trackAngle - car.heading);
      out[k++] = Math.sin(err);
      out[k++] = Math.cos(err);
    }
    if (featureEnabled(config, 'lateral')) {
      out[k++] = clamp(
        car.lateral / (track.halfWidths ? track.halfWidths[car.lastIndex] : track.halfWidth),
        -1,
        1
      );
    }
    if (featureEnabled(config, 'steer')) {
      out[k++] = clamp(car.steer / config.car.maxSteer, -1, 1);
    }
    return out;
  }

  function actionsFromOutput(raw) {
    return {
      steer: Math.tanh(raw[0]),
      throttle: sigmoid(raw[1]),
      brake: sigmoid(raw[2])
    };
  }

  Racer.nn = {
    EXTRA_INPUTS,
    OUTPUTS,
    HIDDEN_ACTIVATIONS,
    inputSpecs,
    inputSize,
    rayEnabled,
    featureEnabled,
    layerSizes,
    genomeLength,
    randomGenome,
    buildNet,
    forward,
    buildInputs,
    actionsFromOutput
  };
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
