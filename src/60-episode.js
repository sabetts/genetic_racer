(function (Racer) {
  'use strict';

  function createEpisode(options) {
    const track = options.track;
    const config = options.config;
    const genomes = options.genomes;
    const generation = options.generation || 0;
    const dt = config.sim.dt;
    let maxSteps;
    if (options.maxSteps != null) {
      maxSteps = options.maxSteps;
    } else if (options.maxSeconds === null || options.maxSeconds === 0) {
      maxSteps = Infinity;
    } else if (typeof options.maxSeconds === 'number' && isFinite(options.maxSeconds)) {
      maxSteps = Math.max(1, Math.round(options.maxSeconds / dt));
    } else {
      maxSteps = Math.max(1, Math.round((track.maxSeconds || config.sim.maxSeconds) / dt));
    }
    const unlimited = maxSteps === Infinity;
    const lapLimit = unlimited ? Math.max(1, Math.floor(options.lapLimit || 2)) : 0;
    const stallSteps = unlimited
      ? Math.max(1, Math.round((config.sim.unlimitedStallSeconds || 10) / dt))
      : 0;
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
    const lastProgress = cars.map((car) => car.maxProgress);
    const stallStepsByCar = new Array(cars.length).fill(0);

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
      const decisionEvery = Math.max(1, Math.floor(config.sim.decisionEvery || 1));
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
            const raw = Racer.nn.forward(car.net, car.inputs, config);
            car.actions = Racer.nn.actionsFromOutput(raw);
          }
          car.update(car.actions, dt);
        }
        if (unlimited) {
          for (let i = 0; i < cars.length; i++) {
            const car = cars[i];
            if (!car.alive || car.finished) continue;
            if (car.laps >= lapLimit) {
              car.finished = true;
              continue;
            }
            if (car.maxProgress > lastProgress[i] + 1e-6) {
              lastProgress[i] = car.maxProgress;
              stallStepsByCar[i] = 0;
            } else {
              stallStepsByCar[i]++;
              if (stallStepsByCar[i] >= stallSteps) {
                car.alive = false;
                car.reason = 'stalled';
                car.speed = 0;
              }
            }
          }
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
      lapLimit,
      unlimited,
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
