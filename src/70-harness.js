(function (Racer) {
  'use strict';

  const { clamp, normalizeAngle } = Racer.math;

  function createHarness(options) {
    const config = options.config;
    const track = options.track;
    const renderer = options.renderer;
    const dt = config.sim.dt;

    const state = {
      track,
      cars: [],
      gen: null,
      alive: 0,
      bestIndex: -1,
      bestFitness: 0,
      everBest: 0,
      simTime: 0,
      stepCount: 0,
      mode: 'idle'
    };

    let renderEnabled = options.render !== false;
    let manualInput = { steer: 0, throttle: 0, brake: 0 };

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
      const steer = clamp((Math.atan2(2 * config.car.wheelBase * Math.sin(err), lookAhead) / config.car.maxSteer), -1, 1);

      const bendIdx = (car.lastIndex + 8) % track.count;
      const bend = Math.abs(
        normalizeAngle(
          Math.atan2(track.tangentY[bendIdx], track.tangentX[bendIdx]) -
            Math.atan2(track.tangentY[car.lastIndex], track.tangentX[car.lastIndex])
        )
      );
      const speedTarget = config.car.maxSpeed * clamp(0.9 - bend * 0.55 - Math.abs(err) * 0.5, 0.22, 0.9);
      const throttle = car.speed < speedTarget ? 1 : 0;
      const brake = car.speed > speedTarget * 1.12 ? 0.7 : 0;
      return { steer, throttle, brake };
    }

    function refreshStats() {
      let alive = 0;
      let best = -1;
      let bestFit = -Infinity;
      for (let i = 0; i < state.cars.length; i++) {
        const car = state.cars[i];
        if (car.alive && !car.finished) alive++;
        if (car.maxProgress > bestFit) {
          bestFit = car.maxProgress;
          best = i;
        }
        if (car.maxProgress > state.everBest) state.everBest = car.maxProgress;
      }
      state.alive = alive;
      state.bestIndex = best;
      state.bestFitness = best < 0 ? 0 : bestFit;
    }

    function startDemo() {
      const car = Racer.spawnCar(track, config);
      car.controller = autopilot;
      car.demo = true;
      state.cars = [car];
      state.gen = null;
      state.mode = 'demo';
      state.simTime = 0;
      state.stepCount = 0;
      state.everBest = 0;
      refreshStats();
      render();
    }

    function startManual() {
      const car = Racer.spawnCar(track, config);
      state.cars = [car];
      state.gen = null;
      state.mode = 'manual';
      state.simTime = 0;
      state.stepCount = 0;
      state.everBest = 0;
      refreshStats();
      render();
    }

    function step(count) {
      count = count == null ? 1 : count;
      for (let s = 0; s < count; s++) {
        let any = false;
        for (let i = 0; i < state.cars.length; i++) {
          const car = state.cars[i];
          if (!car.alive || car.finished) continue;
          any = true;
          car.sense();
          const actions = car.controller ? car.controller(car) : manualInput;
          car.update(actions, dt);
        }
        state.stepCount++;
        state.simTime += dt;
        if (!any) break;
      }
      refreshStats();
      render();
    }

    function render() {
      if (!renderEnabled) return null;
      return renderer.draw({
        track,
        cars: state.cars,
        bestIndex: state.bestIndex,
        gen: state.gen,
        alive: state.alive,
        bestFitness: state.bestFitness,
        everBest: state.everBest,
        simTime: state.simTime
      });
    }

    function setRenderEnabled(enabled) {
      renderEnabled = !!enabled;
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
        progress: car.progress,
        maxProgress: car.maxProgress,
        lateral: car.lateral,
        sensors: Array.from(car.sensors),
        sensorAngles: car.sensorAngles.slice()
      };
    }

    function getCars() {
      return state.cars.map(carSnapshot);
    }

    function snapshot() {
      return {
        mode: state.mode,
        gen: state.gen,
        alive: state.alive,
        bestIndex: state.bestIndex,
        bestFitness: state.bestFitness,
        everBest: state.everBest,
        simTime: state.simTime,
        stepCount: state.stepCount,
        cars: getCars()
      };
    }

    function getTrackInfo() {
      return {
        count: track.count,
        totalLength: track.totalLength,
        halfWidth: track.halfWidth,
        bounds: track.bounds,
        start: { x: track.startX, y: track.startY, heading: track.startHeading },
        centerline: Array.from({ length: track.count }, (_, i) => [track.cx[i], track.cy[i]])
      };
    }

    startDemo();

    return {
      state,
      config,
      track,
      startDemo,
      startManual,
      step,
      render,
      setRenderEnabled,
      setInput,
      getCars,
      getTrackInfo,
      snapshot,
      autopilot
    };
  }

  Racer.createHarness = createHarness;
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
