(function (Racer) {
  'use strict';

  Racer.config = {
    seed: 20261207,

    sim: {
      dt: 1 / 60,
      maxSeconds: 22,
      decisionEvery: 2
    },

    track: {
      width: 100,
      samplesPerSegment: 14,
      startControlIndex: 0,
      controlPoints: [
        [640, 80],
        [810, 100],
        [960, 180],
        [1050, 310],
        [1050, 460],
        [950, 570],
        [810, 630],
        [680, 625],
        [560, 595],
        [440, 615],
        [310, 625],
        [190, 520],
        [170, 380],
        [250, 250],
        [390, 170],
        [530, 120]
      ]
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
      padding: 52
    }
  };
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
