(function (Racer) {
  'use strict';

  Racer.config = {
    seed: 20261207,

    sim: {
      dt: 1 / 60,
      maxSeconds: 40
    },

    track: {
      width: 100,
      samplesPerSegment: 14,
      startControlIndex: 0,
      controlPoints: [
        [240, 560],
        [210, 380],
        [300, 240],
        [470, 170],
        [650, 190],
        [760, 300],
        [740, 430],
        [830, 520],
        [1000, 520],
        [1120, 420],
        [1140, 260],
        [1030, 150],
        [860, 100],
        [650, 90],
        [450, 110],
        [300, 170]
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
      rolling: 18
    },

    nn: {
      hidden: [16, 12],
      inputActivation: 'tanh',
      outputActivation: 'tanh'
    },

    ga: {
      population: 120,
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
