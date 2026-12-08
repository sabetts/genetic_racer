(function (Racer) {
  'use strict';

  const { clamp, gaussian } = Racer.math;

  const EXTRA_INPUTS = 5;
  const OUTPUTS = 2;

  function inputSize(config) {
    return config.sensors.anglesDeg.length + EXTRA_INPUTS;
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
      const fanScale = (scale || 1) / Math.sqrt(inSize);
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
    genome[outBias + 1] = 1.3;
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

  function forward(net, input) {
    let prev = input;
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
        dst[o] = isOutput ? sum : Math.tanh(sum);
      }
      prev = dst;
    }
    return prev;
  }

  function buildInputs(car, track, config, out) {
    const n = car.sensors.length;
    const range = config.sensors.range;
    for (let i = 0; i < n; i++) {
      out[i] = clamp(car.sensors[i] / range, 0, 1);
    }
    const i = car.lastIndex;
    const trackAngle = Math.atan2(track.tangentY[i], track.tangentX[i]);
    const err = Racer.math.normalizeAngle(trackAngle - car.heading);
    out[n] = clamp(car.speed / config.car.maxSpeed, 0, 1.2);
    out[n + 1] = Math.sin(err);
    out[n + 2] = Math.cos(err);
    out[n + 3] = clamp(
      car.lateral / (track.halfWidths ? track.halfWidths[car.lastIndex] : track.halfWidth),
      -1,
      1
    );
    out[n + 4] = clamp(car.steer / config.car.maxSteer, -1, 1);
    return out;
  }

  function actionsFromOutput(raw) {
    const steer = Math.tanh(raw[0]);
    const drive = Math.tanh(raw[1]);
    return {
      steer,
      drive,
      throttle: drive > 0 ? drive : 0,
      brake: drive < 0 ? -drive : 0
    };
  }

  Racer.nn = {
    EXTRA_INPUTS,
    OUTPUTS,
    inputSize,
    layerSizes,
    genomeLength,
    randomGenome,
    buildNet,
    forward,
    buildInputs,
    actionsFromOutput
  };
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
