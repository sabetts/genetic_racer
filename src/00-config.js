(function (Racer) {
  'use strict';

  Racer.config = {
    seed: 20261207,

    sim: {
      dt: 1 / 60,
      maxSeconds: 30,
      decisionEvery: 2,
      unlimitedStallSeconds: 10,
      runDurations: [10, 20, 30, 45, 60, 90, 120]
    },

    track: {
      defaultId: 'circuit',
      samplesPerSegment: 14,
      startControlIndex: 0
    },
    sensors: {
      anglesDeg: [-70, -40, -15, 0, 15, 40, 70],
      range: 180
    },

    car: {
      length: 28,
      width: 15,
      wheelBase: 19,
      radius: 6,
      maxSteer: 0.55,
      steerRate: 7,
      maxSpeed: 340,
      accel: 200,
      brakeDecel: 520,
      drag: 0.5,
      rolling: 18,
      stuckSeconds: 2.5
    },

    nn: {
      hidden: [16, 12],
      inputActivation: 'tanh',
      outputActivation: 'tanh'
    },

    ga: {
      population: 100,
      elite: 2,
      tournament: 4,
      crossoverRate: 0.9,
      mutationRate: 0.08,
      mutationSigma: 0.06,
      resetRate: 0.004
    },

    render: {
      logicalWidth: 1280,
      logicalHeight: 800,
      padding: 52,
      compactPadding: 12,
      trackEdgeWidth: 8,
      cameraLookAhead: 90,
      cameraFollowLookAheadFraction: 0.16,
      cameraFollowDefault: 0.2,
      cameraFollowSmoothSlow: 0.75,
      cameraFollowSmoothFast: 0.18,
      cameraMaxSpeed: 3200,
      cameraZoomRate: 4.5,
      cameraResetSmoothTime: 0.22,
      cameraResetMaxSpeed: 5200,
      cameraResetSeconds: 0.8,
      minimapWidth: 248,
      minimapHeight: 156
    }
  };
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
