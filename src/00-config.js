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
      drag: 0.3,
      rolling: 18,
      surfaceGrip: 0.5,
      stuckSeconds: 2.5
    },

    nn: {
      hidden: [16, 12],
      hiddenActivation: 'tanh',
      inputActivation: 'tanh',
      outputActivation: 'tanh',
      inputs: {
        rays: [true, true, true, true, true, true, true],
        speed: true,
        heading: true,
        lateral: true,
        steer: true
      }
    },

    ga: {
      population: 100,
      elite: 2,
      tournament: 4,
      crossover: true,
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
      fitDockGap: 8,
      trackEdgeWidth: 8,
      cameraLookAhead: 90,
      cameraFollowLookAheadFraction: 0.16,
      cameraFollowDefault: 0.2,
      cameraFollowMaxZoom: 4,
      cameraFollowSmoothSlow: 0.75,
      cameraFollowSmoothFast: 0.18,
      cameraMaxSpeed: 3200,
      cameraZoomRate: 4.5,
      cameraResetSmoothTime: 0.22,
      cameraResetMaxSpeed: 5200,
      cameraResetSeconds: 0.8,
      skidThreshold: 0.1,
      skidMinSpeed: 65,
      skidMinLateral: 12,
      skidFadeSeconds: 8,
      skidMaxSegments: 2000,
      minimapWidth: 248,
      minimapHeight: 156
    }
  };

  Racer.tuning = {
    hiddenActivations: ['tanh', 'relu', 'sigmoid', 'sin'],
    ranges: {
      population: [10, 400],
      elite: [0, 20],
      tournament: [1, 12],
      crossoverRate: [0, 1],
      mutationRate: [0, 0.5],
      mutationSigma: [0.005, 0.5],
      resetRate: [0, 0.05],
      hiddenDepth: [1, 4],
      hiddenWidth: [2, 32],
      sensorsRange: [60, 400],
      decisionEvery: [1, 6],
      maxSpeed: [100, 600],
      accel: [50, 500],
      brakeDecel: [100, 1000],
      maxSteerDeg: [15, 70],
      surfaceGrip: [0.15, 1.5]
    }
  };
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
