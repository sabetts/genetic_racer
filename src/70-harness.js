(function (Racer) {
  'use strict';

  const { clamp, normalizeAngle } = Racer.math;

  function createHarness(options) {
    const config = options.config;
    let track = options.track;
    const renderer = options.renderer;
    const dt = config.sim.dt;
    const decisionEvery = Math.max(1, Math.floor(config.sim.decisionEvery || 1));

    const state = {
      track,
      cars: [],
      gen: 0,
      alive: 0,
      bestIndex: -1,
      leaderIndex: -1,
      bestFitness: 0,
      bestLaps: 0,
      everBest: 0,
      simTime: 0,
      stepCount: 0,
      mode: 'idle',
      onlyBest: false,
      cameraMode: options.cameraMode || (options.track && options.track.camera) || 'fit',
      cameraFollow:
        options.cameraFollow != null
          ? clamp(options.cameraFollow, 0, 1)
          : config.render.cameraFollowDefault,
      timeLimitSeconds: options.timeLimitSeconds,
      lapLimit: options.lapLimit != null ? Math.max(1, Math.floor(options.lapLimit)) : 2,
      runToken: 0
    };

    let renderEnabled = options.render !== false;
    let manualInput = { steer: 0, throttle: 0, brake: 0 };
    let evolver = null;
    let episode = null;
    let autoNext = true;
    let lastBrain = null;
    let lastBrainKey = '';
    let seedGenomes = null;

    function autopilot(car) {
      const lookAhead = 60 + car.speed * 0.45;
      let idx = car.lastIndex;
      let walked = 0;
      while (walked < lookAhead) {
        walked += track.segLength[idx];
        idx = (idx + 1) % track.count;
      }
      const tx = track.cx[idx];
      const ty = track.cy[idx];
      const desired = Math.atan2(ty - car.y, tx - car.x);
      const err = normalizeAngle(desired - car.heading);
      const steer = clamp(
        Math.atan2(2 * config.car.wheelBase * Math.sin(err), lookAhead) / config.car.maxSteer,
        -1,
        1
      );

      const bendIdx = (car.lastIndex + 8) % track.count;
      const bend = Math.abs(
        normalizeAngle(
          Math.atan2(track.tangentY[bendIdx], track.tangentX[bendIdx]) -
            Math.atan2(track.tangentY[car.lastIndex], track.tangentX[car.lastIndex])
        )
      );
      const speedTarget =
        config.car.maxSpeed * clamp(0.9 - bend * 0.55 - Math.abs(err) * 0.5, 0.22, 0.9);
      return {
        steer,
        throttle: car.speed < speedTarget ? 1 : 0,
        brake: car.speed > speedTarget * 1.12 ? 0.7 : 0
      };
    }

    function syncFromEpisode() {
      if (!episode) return;
      state.gen = episode.generation;
      state.cars = episode.cars;
      state.simTime = episode.simTime;
      state.stepCount = episode.stepCount;
      state.alive = episode.aliveCount;
      state.bestIndex = episode.bestIndex;
      state.leaderIndex = episode.leaderIndex;
      let best = -Infinity;
      for (let i = 0; i < episode.cars.length; i++) {
        const p = episode.cars[i].maxProgress;
        if (p > best) best = p;
        if (p > state.everBest) state.everBest = p;
      }
      state.bestFitness = isFinite(best) ? best : 0;
      const bestCar = episode.cars[episode.bestIndex];
      state.bestLaps = bestCar ? bestCar.laps || 0 : 0;
    }

    function resetEvolution(seed) {
      evolver = Racer.createEvolver({
        config,
        track,
        seed: seed != null ? seed : config.seed,
        genomes: seedGenomes || undefined,
        timeLimitSeconds: state.timeLimitSeconds,
        lapLimit: state.lapLimit
      });
      episode = null;
      state.cars = [];
      state.gen = 0;
      state.alive = 0;
      state.bestIndex = -1;
      state.leaderIndex = -1;
      state.bestFitness = 0;
      state.bestLaps = 0;
      state.everBest = 0;
      state.simTime = 0;
      state.stepCount = 0;
      state.mode = 'evolve';
      lastBrain = null;
      lastBrainKey = '';
      state.runToken += 1;
      render();
      return evolver.getStats();
    }

    function startGeneration() {
      if (!evolver) resetEvolution();
      episode = evolver.beginGeneration();
      syncFromEpisode();
      state.runToken += 1;
      render();
      return episode;
    }

    function completeActive() {
      if (!episode) return null;
      const summary = evolver.completeGeneration(episode);
      state.everBest = Math.max(state.everBest, summary.bestFitness);
      state.bestFitness = summary.bestFitness;
      state.bestLaps = summary.laps || 0;
      state.alive = 0;
      state.cars = [];
      state.simTime = summary.time;
      state.stepCount = summary.steps;
      episode = null;
      return summary;
    }

    function tick(count) {
      count = count == null ? 1 : count;
      if (state.mode !== 'evolve') {
        for (let s = 0; s < count; s++) {
          let active = false;
          for (let i = 0; i < state.cars.length; i++) {
            const car = state.cars[i];
            if (!car.alive || car.finished) continue;
            active = true;
            car.sense();
            const actions = car.controller ? car.controller(car) : manualInput;
            car.update(actions, dt);
          }
          state.stepCount++;
          state.simTime += dt;
          if (!active) break;
        }
        if (state.mode === 'demo') refreshDemo();
        return state;
      }

      if (!episode) startGeneration();
      let remaining = count;
      while (remaining > 0) {
        if (episode.done) {
          completeActive();
          if (!autoNext) {
            return state;
          }
          startGeneration();
        }
        const before = episode.stepCount;
        episode.tick(Math.min(remaining, 60));
        remaining -= Math.max(1, episode.stepCount - before);
        syncFromEpisode();
      }
      return state;
    }

    function refreshDemo() {
      const car = state.cars[0];
      if (car) {
        state.bestIndex = 0;
        state.leaderIndex = 0;
        state.bestFitness = car.maxProgress;
        state.bestLaps = car.laps || 0;
        state.everBest = Math.max(state.everBest, car.maxProgress);
        state.alive = car.alive && !car.finished ? 1 : 0;
      }
    }

    function startDemo() {
      const car = Racer.spawnCar(track, config);
      car.controller = autopilot;
      car.demo = true;
      state.cars = [car];
      state.gen = 0;
      state.mode = 'demo';
      state.simTime = 0;
      state.stepCount = 0;
      state.everBest = 0;
      refreshDemo();
      render();
      return car;
    }

    function startManual() {
      const car = Racer.spawnCar(track, config);
      state.cars = [car];
      state.gen = 0;
      state.mode = 'manual';
      state.simTime = 0;
      state.stepCount = 0;
      state.everBest = 0;
      refreshDemo();
      render();
      return car;
    }

    function stepGeneration() {
      if (state.mode !== 'evolve') resetEvolution();
      if (!episode) startGeneration();
      while (!episode.done) episode.tick(60);
      const summary = completeActive();
      render();
      return summary;
    }

    function runGenerations(count) {
      if (state.mode !== 'evolve') resetEvolution();
      if (episode) completeActive();
      const summaries = [];
      for (let i = 0; i < count; i++) summaries.push(stepGeneration());
      return summaries;
    }

    function runGeneration() {
      return runGenerations(1)[0];
    }

    function render(options) {
      options = options || {};
      if (!renderEnabled) return null;
      return renderer.draw({
        track,
        cars: state.cars,
        bestIndex: state.bestIndex,
        leaderIndex: state.leaderIndex,
        cameraMode: state.cameraMode,
        trackName: track.name,
        gen: state.mode === 'evolve' ? state.gen : null,
        alive: state.alive,
        bestFitness: state.bestFitness,
        bestLaps: state.bestLaps,
        everBest: state.everBest,
        onlyBest: state.onlyBest,
        simTime: state.simTime,
        cameraFollow: state.cameraFollow,
        runToken: state.runToken,
        dtSim: options.dtSim,
        dtReal: options.dtReal,
        snapCamera: !!options.snapCamera
      });
    }

    function setRenderEnabled(enabled) {
      renderEnabled = !!enabled;
    }

    function setOnlyBest(value) {
      state.onlyBest = !!value;
      render();
    }

    function setAutoNext(enabled) {
      autoNext = !!enabled;
    }

    function setCameraMode(mode) {
      if (mode !== 'fit' && mode !== 'follow') return;
      state.cameraMode = mode;
      render();
    }

    function setCameraFollow(value) {
      state.cameraFollow = clamp(value, 0, 1);
      render();
    }

    function setTimeLimit(value) {
      state.timeLimitSeconds = value;
      if (evolver && evolver.setTimeLimit) evolver.setTimeLimit(value);
    }

    function setLapLimit(value) {
      state.lapLimit = Math.max(1, Math.floor(value || 2));
      if (evolver && evolver.setLapLimit) evolver.setLapLimit(state.lapLimit);
    }

    function setTrackById(id, options2) {
      const def = Racer.getTrackDef(id);
      if (!def) throw new Error(`Unknown track: ${id}`);
      track = Racer.buildTrack(def);
      Racer.track = track;
      state.track = track;
      state.cameraMode = (options2 && options2.cameraMode) || track.camera || 'fit';
      lastBrain = null;
      lastBrainKey = '';
      if (renderer && renderer.resetCamera) renderer.resetCamera();
      resetEvolution(options2 && options2.seed != null ? options2.seed : undefined);
      return getTrackInfo();
    }

    function getTracks() {
      return Racer.trackDefs.map((def) => ({
        id: def.id,
        name: def.name,
        camera: def.camera || 'fit',
        cameraSpan: def.cameraSpan || 700,
        maxSeconds: def.maxSeconds || config.sim.maxSeconds,
        width: def.width,
        widths: def.widths ? def.widths.slice() : null,
        baleCount: def.bales ? def.bales.length : 0
      }));
    }

    function setInput(input) {
      manualInput = {
        steer: clamp(input.steer || 0, -1, 1),
        throttle: clamp(input.throttle || 0, 0, 1),
        brake: clamp(input.brake || 0, 0, 1)
      };
    }

    function carSnapshot(car, index) {
      return {
        index,
        x: car.x,
        y: car.y,
        heading: car.heading,
        speed: car.speed,
        steer: car.steer,
        throttle: car.throttle,
        brake: car.brake,
        alive: car.alive,
        finished: !!car.finished,
        reason: car.reason,
        hitBale: car.hitBale,
        progress: car.progress,
        maxProgress: car.maxProgress,
        lateral: car.lateral,
        laps: car.laps || 0,
        lastIndex: car.lastIndex,
        sensors: Array.from(car.sensors),
        sensorAngles: car.sensorAngles.slice()
      };
    }

    function getCars() {
      return state.cars.map(carSnapshot);
    }

    function getStats() {
      const stats = evolver ? evolver.getStats() : null;
      return {
        mode: state.mode,
        generation: state.gen,
        trackId: track.id,
        trackName: track.name,
        alive: state.alive,
        leaderIndex: state.leaderIndex,
        cameraMode: state.cameraMode,
        camera: renderer && renderer.stats ? renderer.stats.camera : null,
        baleCount: track.baleCount,
        minWidth: track.minWidth,
        maxWidth: track.maxWidth,
        bestFitness: state.bestFitness,
        bestLaps: state.bestLaps,
        everBest: stats ? stats.bestEverFitness : state.everBest,
        everBestGeneration: stats ? stats.bestEverGeneration : -1,
        simTime: state.simTime,
        stepCount: state.stepCount,
        episodeProgress: episode ? episode.stepCount / episode.maxSteps : 0,
        episodeDone: episode ? episode.done : true,
        history: stats ? stats.history : [],
        bestEverGenome: stats ? stats.bestEverGenome : null
      };
    }

    function getHistory() {
      return evolver ? evolver.getStats().history : [];
    }

    function getBestGenome() {
      if (evolver && evolver.bestEverGenome) return Array.from(evolver.bestEverGenome);
      if (episode && episode.cars.length) {
        let best = episode.cars[0];
        for (const car of episode.cars) {
          if (car.maxProgress > best.maxProgress) best = car;
        }
        return Array.from(best.genome);
      }
      return null;
    }

    function populationSizesMatch(payload) {
      const sizes = Racer.nn.layerSizes(config);
      if (!Array.isArray(payload.sizes) || payload.sizes.length !== sizes.length) return false;
      for (let i = 0; i < sizes.length; i++) {
        if (payload.sizes[i] !== sizes[i]) return false;
      }
      return true;
    }

    function parsePopulation(payload) {
      if (!payload || payload.kind !== 'racer-population') {
        throw new Error('Not a Racer population file');
      }
      if (!populationSizesMatch(payload)) {
        throw new Error('Population is incompatible with this network');
      }
      const expected = Racer.nn.genomeLength(Racer.nn.layerSizes(config));
      if (!Array.isArray(payload.population) || payload.population.length === 0) {
        throw new Error('Population is empty');
      }
      const genomes = [];
      for (const genome of payload.population) {
        if (!genome || genome.length !== expected) {
          throw new Error(`Genome length must be ${expected}`);
        }
        genomes.push(Float32Array.from(genome));
        if (genomes.length >= config.ga.population) break;
      }
      return genomes;
    }

    function exportPopulation() {
      if (!evolver || state.mode !== 'evolve' || !evolver.population.length) return null;
      return {
        version: 1,
        kind: 'racer-population',
        createdAt: new Date().toISOString(),
        trackId: track.id,
        trackName: track.name,
        generation: state.gen,
        sizes: Racer.nn.layerSizes(config),
        sensors: config.sensors,
        population: evolver.population.map((genome) => Array.from(genome))
      };
    }

    function importPopulation(payload, options2) {
      const genomes = parsePopulation(payload);
      seedGenomes = genomes;
      if (!options2 || options2.reset !== false) {
        resetEvolution(options2 && options2.seed != null ? options2.seed : undefined);
      }
      return {
        count: genomes.length,
        sourceTrack: payload.trackName || payload.trackId || 'unknown',
        sourceGeneration: payload.generation != null ? payload.generation : null
      };
    }

    function getPopulation() {
      if (!evolver) return [];
      return evolver.population.map((genome) => Array.from(genome));
    }

    function clearPopulation() {
      seedGenomes = null;
      resetEvolution();
    }

    function brainInputLabels() {
      const sensors = config.sensors.anglesDeg.map((angle) => `${angle > 0 ? '+' : ''}${angle}\u00b0`);
      return sensors.concat(['speed', 'sin', 'cos', 'lateral', 'steer']);
    }

    function getLeaderBrain() {
      const car = state.leaderIndex >= 0 ? state.cars[state.leaderIndex] : null;
      if (!episode || !car || !car.net || !car.inputs) {
        if (lastBrain) lastBrain.stale = true;
        return lastBrain;
      }

      const decisionStep = Math.floor(state.stepCount / decisionEvery);
      const key = `${state.gen}:${state.leaderIndex}:${decisionStep}`;
      if (lastBrain && key === lastBrainKey) return lastBrain;

      const sizes = Racer.nn.layerSizes(config);
      const layers = sizes.map((size, index) => ({
        name: index === 0 ? 'input' : index === sizes.length - 1 ? 'output' : `hidden ${index}`,
        size,
        values: index === 0 ? Array.from(car.inputs) : Array.from(car.net.acts[index])
      }));

      const weights = [];
      const biases = [];
      for (let i = 1; i < sizes.length; i++) {
        weights.push(Array.from(car.net.layers[i - 1].W));
        biases.push(Array.from(car.net.layers[i - 1].B));
      }

      const rawOutputs = layers[layers.length - 1].values.slice();
      const actions = Racer.nn.actionsFromOutput(rawOutputs);

      lastBrain = {
        index: state.leaderIndex,
        generation: state.gen,
        step: state.stepCount,
        decisionStep,
        time: state.simTime,
        progress: car.maxProgress,
        laps: car.laps || 0,
        speed: car.speed,
        alive: !!car.alive,
        finished: !!car.finished,
        stale: false,
        sizes,
        labels: brainInputLabels(),
        inputs: layers[0].values.slice(),
        layers,
        weights,
        biases,
        rawOutputs,
        actions
      };
      lastBrainKey = key;
      return lastBrain;
    }

    function getTrackInfo() {
      return {
        id: track.id,
        name: track.name,
        camera: track.camera,
        cameraSpan: track.cameraSpan,
        maxSeconds: track.maxSeconds,
        count: track.count,
        totalLength: track.totalLength,
        halfWidth: track.halfWidth,
        minWidth: track.minWidth,
        maxWidth: track.maxWidth,
        baleCount: track.baleCount,
        bales: track.bales.map((bale) => ({
          index: bale.index,
          x: bale.x,
          y: bale.y,
          angle: bale.angle,
          length: bale.length,
          width: bale.width
        })),
        bounds: track.bounds,
        start: { x: track.startX, y: track.startY, heading: track.startHeading },
        centerline: Array.from({ length: track.count }, (_, i) => [track.cx[i], track.cy[i]])
      };
    }

    function snapshot() {
      return Object.assign({ cars: getCars(), track: getTrackInfo() }, getStats());
    }

    resetEvolution();

    return {
      state,
      config,
      get track() {
        return track;
      },
      get cameraMode() {
        return state.cameraMode;
      },
      resetEvolution,
      startGeneration,
      completeActive,
      stepGeneration,
      runGeneration,
      runGenerations,
      tick,
      render,
      setRenderEnabled,
      setAutoNext,
      setOnlyBest,
      setCameraMode,
      setCameraFollow,
      setTimeLimit,
      setLapLimit,
      setTrackById,
      getTracks,
      setInput,
      getCars,
      getStats,
      getHistory,
      getBestGenome,
      exportPopulation,
      importPopulation,
      getPopulation,
      clearPopulation,
      getLeaderBrain,
      getTrackInfo,
      snapshot,
      startDemo,
      startManual,
      autopilot,
      get episode() {
        return episode;
      },
      get evolver() {
        return evolver;
      }
    };
  }

  Racer.createHarness = createHarness;
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
