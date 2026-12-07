(function (Racer) {
  'use strict';

  const { clamp, normalizeAngle } = Racer.math;
  const DEG = Math.PI / 180;

  function spawnCar(track, config, options) {
    const cc = config.car;
    const yaw = options && options.heading != null ? options.heading : track.startHeading;
    const car = {
      x: options && options.x != null ? options.x : track.startX,
      y: options && options.y != null ? options.y : track.startY,
      heading: yaw,
      speed: 0,
      steer: 0,
      throttle: 0,
      brake: 0,
      alive: true,
      finished: false,
      reason: null,
      lastIndex: track.startIndex,
      lastRawProgress: 0,
      progress: 0,
      maxProgress: 0,
      laps: 0,
      lateral: 0,
      stuckSteps: 0,
      actions: null,
      sensorAngles: config.sensors.anglesDeg.map((deg) => deg * DEG),
      sensors: new Float32Array(config.sensors.anglesDeg.length).fill(config.sensors.range),
      hidden: false
    };

    car.sense = function sense() {
      const range = config.sensors.range;
      for (let i = 0; i < car.sensorAngles.length; i++) {
        const a = car.heading + car.sensorAngles[i];
        car.sensors[i] = track.raycast(car.x, car.y, Math.cos(a), Math.sin(a), range);
      }
    };

    car.update = function update(actions, dt) {
      if (!car.alive || car.finished) return;
      dt = dt || config.sim.dt;

      const steerInput = clamp(actions && actions.steer != null ? actions.steer : 0, -1, 1);
      const throttle = clamp(actions && actions.throttle != null ? actions.throttle : 0, 0, 1);
      const brake = clamp(actions && actions.brake != null ? actions.brake : 0, 0, 1);

      car.throttle = throttle;
      car.brake = brake;

      const steerTarget = steerInput * cc.maxSteer;
      const steerDelta = clamp(steerTarget - car.steer, -cc.steerRate * dt, cc.steerRate * dt);
      car.steer += steerDelta;

      let accel = throttle * cc.accel - brake * cc.brakeDecel;
      accel -= cc.drag * car.speed;
      if (car.speed > 0) accel -= cc.rolling;
      car.speed = clamp(car.speed + accel * dt, 0, cc.maxSpeed);

      if (car.speed > 0.01) {
        const yawRate = (car.speed / cc.wheelBase) * Math.tan(car.steer);
        car.heading = normalizeAngle(car.heading + yawRate * dt);
        car.x += Math.cos(car.heading) * car.speed * dt;
        car.y += Math.sin(car.heading) * car.speed * dt;
      }

      const hit = track.collisionAt(car.x, car.y, cc.radius);
      if (hit) {
        car.alive = false;
        car.reason = hit.type;
        car.hitBale = hit.baleIndex;
        car.speed = 0;
        return;
      }

      const near = track.nearest(car.x, car.y, car.lastIndex);
      car.lastIndex = near.index;
      car.lateral = near.lateral;

      let delta = near.progress - car.lastRawProgress;
      if (delta > track.totalLength / 2) delta -= track.totalLength;
      if (delta < -track.totalLength / 2) delta += track.totalLength;
      car.lastRawProgress = near.progress;
      car.progress += delta;

      if (car.progress > car.maxProgress) car.maxProgress = car.progress;
      car.laps = Math.floor(car.maxProgress / track.totalLength);

      if (car.speed < 3) {
        car.stuckSteps++;
        if (car.stuckSteps > (cc.stuckSeconds || 2.5) / dt) {
          car.alive = false;
          car.reason = 'stuck';
        }
      } else {
        car.stuckSteps = 0;
      }
    };

    car.sense();
    return car;
  }

  Racer.spawnCar = spawnCar;
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
