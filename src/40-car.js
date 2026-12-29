(function (Racer) {
  'use strict';

  const { clamp, normalizeAngle } = Racer.math;
  const DEG = Math.PI / 180;
  const CAR_MASS = 1;
  const GRAVITY = 700;
  const FRONT_WEIGHT = 0.6;
  const FRONT_CORNERING = 2600;
  const REAR_CORNERING = 700;
  const LOW_SPEED_GRIP = 25;
  const COAST_YAW_DAMPING = 1400;
  const BRAKE_LOCK_START = 0.55;
  const BRAKE_LOCK_FULL = 0.9;
  const LOCKED_LATERAL = 0.25;
  const LOCKED_BRAKE = 0.5;
  const SUBSTEPS = 2;

  function steeringScale(speed, config) {
    const maxSpeed = Math.max(1, config.car.maxSpeed);
    const ratio = clamp((speed || 0) / maxSpeed, 0, 1);
    return clamp(1 - ratio * 1.05, 0.12, 1);
  }

  function spawnCar(track, config, options) {
    const cc = config.car;
    const yaw = options && options.heading != null ? options.heading : track.startHeading;
    const car = {
      x: options && options.x != null ? options.x : track.startX,
      y: options && options.y != null ? options.y : track.startY,
      heading: yaw,
      speed: 0,
      vx: 0,
      vy: 0,
      yawRate: 0,
      slipAngle: 0,
      frontSlip: 0,
      rearSlip: 0,
      locked: 0,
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

      const steerTarget = steerInput * cc.maxSteer * steeringScale(car.speed, config);
      const steerDelta = clamp(steerTarget - car.steer, -cc.steerRate * dt, cc.steerRate * dt);
      car.steer += steerDelta;

      const frontDist = cc.wheelBase * (1 - FRONT_WEIGHT);
      const rearDist = cc.wheelBase - frontDist;
      const inertia = (CAR_MASS * (cc.length * cc.length + cc.width * cc.width)) / 12;
      const grip = Math.max(0.05, cc.surfaceGrip != null ? cc.surfaceGrip : 1);
      const frontLoad = CAR_MASS * GRAVITY * (rearDist / cc.wheelBase);
      const rearLoad = CAR_MASS * GRAVITY * (frontDist / cc.wheelBase);
      const frontLimit = grip * frontLoad;
      const rearLimit = grip * rearLoad;
      const h = dt / SUBSTEPS;

      for (let step = 0; step < SUBSTEPS; step++) {
        const vx = car.vx;
        const vy = car.vy;
        const r = car.yawRate;
        const speedMagnitude = Math.hypot(vx, vy);
        const vRef = Math.max(vx, LOW_SPEED_GRIP);
        const gripBlend = clamp(speedMagnitude / LOW_SPEED_GRIP, 0, 1);
        const delta = car.steer;
        const cosD = Math.cos(delta);
        const sinD = Math.sin(delta);

        const frontSlip = clamp(Math.atan2(vy + frontDist * r, vRef) - delta, -1.1, 1.1);
        const rearSlip = clamp(Math.atan2(vy - rearDist * r, vRef), -1.1, 1.1);
        car.frontSlip = frontSlip;
        car.rearSlip = rearSlip;

        const engineForce = throttle * cc.accel * CAR_MASS;
        const brakeForce = brake * cc.brakeDecel * CAR_MASS;
        const lockAmount =
          clamp((brake - BRAKE_LOCK_START) / (BRAKE_LOCK_FULL - BRAKE_LOCK_START), 0, 1) *
          clamp(speedMagnitude / 35, 0, 1);
        car.locked = lockAmount;
        const lateralGrip = 1 - lockAmount * (1 - LOCKED_LATERAL);
        const brakeGrip = 1 - lockAmount * (1 - LOCKED_BRAKE);
        let frontBrake = -brakeForce * 0.6 * brakeGrip;
        let frontLat = -FRONT_CORNERING * frontSlip * gripBlend * lateralGrip;
        const frontMag = Math.hypot(frontBrake, frontLat);
        if (frontMag > frontLimit) {
          const scale = frontLimit / Math.max(frontMag, 1e-6);
          frontBrake *= scale;
          frontLat *= scale;
        }
        const frontLong = engineForce + frontBrake;

        let rearLong = -brakeForce * 0.4 * brakeGrip;
        let rearLat = -REAR_CORNERING * rearSlip * gripBlend * lateralGrip;
        const rearMag = Math.hypot(rearLong, rearLat);
        if (rearMag > rearLimit) {
          const scale = rearLimit / Math.max(rearMag, 1e-6);
          rearLong *= scale;
          rearLat *= scale;
        }

        const frontBodyX = frontLong * cosD - frontLat * sinD;
        const frontBodyY = frontLong * sinD + frontLat * cosD;
        let forceX = frontBodyX + rearLong;
        const forceY = frontBodyY + rearLat;
        forceX -= cc.drag * vx;
        if (Math.abs(vx) > 0.01) forceX -= cc.rolling * CAR_MASS * Math.sign(vx);

        const yawTorque =
          frontDist * frontBodyY -
          rearDist * rearLat -
          COAST_YAW_DAMPING * r * clamp(1 - Math.abs(steerInput), 0, 1);
        let nextVx = vx + (forceX / CAR_MASS + r * vy) * h;
        let nextVy = vy + (forceY / CAR_MASS - r * vx) * h;
        let nextR = r + (yawTorque / inertia) * h;

        if (throttle < 0.01 && brake < 0.01 && speedMagnitude < LOW_SPEED_GRIP) {
          const settle = Math.exp(-8 * h);
          nextVy *= settle;
          nextR *= settle;
        }
        if (nextVx < 0) nextVx = 0;
        if (nextVx > cc.maxSpeed) nextVx = cc.maxSpeed;

        const headingMid = car.heading + nextR * h * 0.5;
        const cosH = Math.cos(headingMid);
        const sinH = Math.sin(headingMid);
        car.x += (nextVx * cosH - nextVy * sinH) * h;
        car.y += (nextVx * sinH + nextVy * cosH) * h;
        car.heading = normalizeAngle(car.heading + nextR * h);
        car.vx = nextVx;
        car.vy = nextVy;
        car.yawRate = nextR;
      }

      car.speed = Math.max(0, car.vx);
      car.slipAngle = Math.atan2(car.vy, Math.max(car.vx, LOW_SPEED_GRIP));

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

      if (Math.hypot(car.vx, car.vy) < 3) {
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

  Racer.carSteerScale = steeringScale;
  Racer.spawnCar = spawnCar;
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
