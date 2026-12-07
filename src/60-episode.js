(function (Racer) {
  'use strict';

  function createEpisode(options) {
    const track = options.track;
    const config = options.config;
    const genomes = options.genomes;
    const generation = options.generation || 0;
    const dt = config.sim.dt;
    const decisionEvery = Math.max(1, Math.floor(config.sim.decisionEvery || 1));
    const maxSteps =
      options.maxSteps || Math.round((track.maxSeconds || config.sim.maxSeconds) / dt);
    const sizes = Racer.nn.layerSizes(config);
    const inputSize = Racer.nn.inputSize(config);

    const cars = genomes.map((genome, index) => {
      const car = Racer.spawnCar(track, config);
      car.net = Racer.nn.buildNet(sizes, genome);
      car.genome = genome;
      car.genomeIndex = index;
      car.inputs = new Float32Array(inputSize);
      return car;
    });

    let stepCount = 0;
    let done = false;
    let results = null;
    let bestIndex = 0;
    let leaderIndex = 0;
    let aliveCount = cars.length;
    let finishedCount = 0;

    function refresh() {
      aliveCount = 0;
      finishedCount = 0;
      let bestProgress = -Infinity;
      let bestAliveProgress = -Infinity;
      bestIndex = 0;
      leaderIndex = -1;
      for (let i = 0; i < cars.length; i++) {
        const car = cars[i];
        const running = car.alive && !car.finished;
        if (running) aliveCount++;
        if (car.laps >= 1) finishedCount++;
        if (car.maxProgress > bestProgress) {
          bestProgress = car.maxProgress;
          bestIndex = i;
        }
        if (running && car.maxProgress > bestAliveProgress) {
          bestAliveProgress = car.maxProgress;
          leaderIndex = i;
        }
      }
      if (leaderIndex < 0) leaderIndex = bestIndex;
    }

    function tick(count) {
      count = count == null ? 1 : count;
      if (done) return false;
      for (let s = 0; s < count && !done; s++) {
        let active = false;
        const decide = stepCount % decisionEvery === 0;
        for (let i = 0; i < cars.length; i++) {
          const car = cars[i];
          if (!car.alive || car.finished) continue;
          active = true;
          if (decide || !car.actions) {
            car.sense();
            Racer.nn.buildInputs(car, track, config, car.inputs);
            const raw = Racer.nn.forward(car.net, car.inputs);
            car.actions = Racer.nn.actionsFromOutput(raw);
          }
          car.update(car.actions, dt);
        }
        stepCount++;
        if (!active || stepCount >= maxSteps) {
          done = true;
        }
      }
      refresh();
      return !done;
    }

    function finish() {
      done = true;
      refresh();
      results = cars.map((car, index) => ({
        index,
        genome: car.genome,
        fitness: car.maxProgress,
        distance: car.maxProgress,
        laps: car.laps || 0,
        finished: !!car.finished,
        alive: !!car.alive,
        reason: car.reason,
        steps: stepCount,
        time: stepCount * dt
      }));
      return results;
    }

    refresh();

    return {
      cars,
      generation,
      maxSteps,
      get stepCount() {
        return stepCount;
      },
      get done() {
        return done;
      },
      get bestIndex() {
        return bestIndex;
      },
      get leaderIndex() {
        return leaderIndex;
      },
      get aliveCount() {
        return aliveCount;
      },
      get finishedCount() {
        return finishedCount;
      },
      get simTime() {
        return stepCount * dt;
      },
      tick,
      finish,
      get results() {
        return results;
      }
    };
  }

  Racer.episode = { createEpisode };
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
