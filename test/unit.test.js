'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadRacer } = require('./helpers/load');

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function setup(overrides) {
  const Racer = loadRacer();
  const config = clone(Racer.config);
  Object.assign(config, overrides || {});
  const track = Racer.buildTrack(Racer.trackDefs[0]);
  return { Racer, config, track };
}

test('seeded random numbers and hashes are deterministic', () => {
  const R = loadRacer();
  const a = R.math.mulberry32(99);
  const b = R.math.mulberry32(99);
  for (let i = 0; i < 8; i++) assert.equal(a(), b());
  assert.notEqual(R.math.hashSeed(1, 2), R.math.hashSeed(1, 3));
  assert.equal(R.math.hashSeed(4, 5), R.math.hashSeed(4, 5));
});

test('catmull-rom sampling is closed and passes through the first control point', () => {
  const R = loadRacer();
  const pts = R.trackDefs[0].controlPoints;
  const sampled = R.math.sampleCatmullRom(pts, 8);
  assert.equal(sampled.length, pts.length * 8 * 2);
  assert.ok(Math.abs(sampled[0] - pts[0][0]) < 1e-9);
  assert.ok(Math.abs(sampled[1] - pts[0][1]) < 1e-9);
  const lastX = sampled[sampled.length - 2];
  const lastY = sampled[sampled.length - 1];
  assert.ok(Math.hypot(lastX - sampled[0], lastY - sampled[1]) < 40);
});

test('ray-segment intersection returns distance or infinity', () => {
  const R = loadRacer();
  assert.equal(R.math.raySegment(0, 0, 1, 0, 5, -2, 5, 2), 5);
  assert.equal(R.math.raySegment(0, 0, 1, 0, -5, -2, -5, 2), Infinity);
  assert.equal(R.math.raySegment(0, 0, 1, 0, 5, 1, 5, 2), Infinity);
});

test('track geometry, sensors, and progress behave', () => {
  const { Racer, config, track } = setup();
  assert.ok(track.count > 100);
  assert.ok(track.totalLength > 1000);
  assert.ok(track.bounds.maxX > track.bounds.minX);

  const atStart = track.nearest(track.startX, track.startY, null);
  assert.ok(atStart.progress < 1);
  assert.ok(atStart.dist < 1);

  const startHalfWidth = track.halfWidths[track.startIndex];
  const sideDistance = track.raycast(
    track.startX,
    track.startY,
    track.normalX[0],
    track.normalY[0],
    config.sensors.range
  );
  assert.ok(sideDistance > startHalfWidth * 0.6, `side distance ${sideDistance}`);
  assert.ok(sideDistance <= startHalfWidth * 1.4, `side distance ${sideDistance}`);

  const centerWall = track.wallDistanceSq(track.cx[20], track.cy[20], config.car.radius);
  assert.ok(centerWall > config.car.radius * config.car.radius);

  let previous = -1;
  for (let i = 0; i < track.count; i += 17) {
    const near = track.nearest(track.cx[i], track.cy[i], null);
    assert.ok(near.progress >= previous - 1e-6, `progress ${near.progress} < ${previous}`);
    previous = near.progress;
  }
});

test('view geometry rotates landscape tracks for portrait views and centers the visual bounds', () => {
  const { Racer, track } = setup();
  const geometry = Racer.viewGeometry;
  const bounds = geometry.visualBounds(track, 8);
  assert.ok(Math.abs(bounds.minX - (track.bounds.minX - 4)) < 1e-9);
  assert.ok(Math.abs(bounds.maxY - (track.bounds.maxY + 4)) < 1e-9);

  const portraitRotation = geometry.chooseRotation(bounds, 390, 704, 12, track.startHeading, 0, false);
  assert.ok(Math.abs(Math.abs(portraitRotation) - Math.PI / 2) < 1e-9);
  assert.ok(portraitRotation < 0, 'start heading should point up in portrait');

  const landscapeRotation = geometry.chooseRotation(
    bounds,
    844,
    308,
    12,
    track.startHeading,
    portraitRotation,
    true
  );
  assert.equal(landscapeRotation, 0);

  const camera = {
    centerX: (bounds.minX + bounds.maxX) / 2,
    centerY: (bounds.minY + bounds.maxY) / 2,
    scale: geometry.fitScale(bounds, 390, 704, 12, portraitRotation),
    rotation: portraitRotation,
    viewX: 0,
    viewY: 0,
    viewW: 390,
    viewH: 704
  };
  const projected = geometry.projectBounds(bounds, camera);
  assert.ok(Math.abs((projected.minX + projected.maxX) / 2 - 195) < 1e-6);
  assert.ok(Math.abs((projected.minY + projected.maxY) / 2 - 352) < 1e-6);
  assert.ok(Math.abs(projected.minX - 12) < 1e-6);
  assert.ok(Math.abs(390 - projected.maxX - 12) < 1e-6);
  assert.ok(projected.minY > 12 && 704 - projected.maxY > 12);
});

test('follow center clamping stays inside the rotated track bounds', () => {
  const Racer = loadRacer();
  const geometry = Racer.viewGeometry;
  const bounds = { minX: 0, minY: 0, maxX: 1000, maxY: 600 };

  const limits = geometry.centerLimits(bounds, 1, 400, 300, 0);
  assert.equal(limits.x.min, 200);
  assert.equal(limits.x.max, 800);
  assert.equal(limits.y.min, 150);
  assert.equal(limits.y.max, 450);
  const clamped = geometry.clampCenter(-100, 1000, bounds, 1, 400, 300, 0);
  assert.equal(clamped.x, 200);
  assert.equal(clamped.y, 450);

  const padded = geometry.centerLimits(bounds, 1, 400 - 24, 300 - 24, 0);
  assert.equal(padded.x.min, 188);
  assert.equal(padded.x.max, 812);
  assert.equal(padded.y.min, 138);
  assert.equal(padded.y.max, 462);

  const rotated = geometry.centerLimits(bounds, 1, 400, 300, Math.PI / 2);
  assert.equal(rotated.x.min, 150);
  assert.equal(rotated.x.max, 850);
  assert.equal(rotated.y.min, 200);
  assert.equal(rotated.y.max, 400);
  const rotatedClamped = geometry.clampCenter(-100, 1000, bounds, 1, 400, 300, Math.PI / 2);
  assert.equal(rotatedClamped.x, 150);
  assert.equal(rotatedClamped.y, 400);

  const oversized = geometry.clampCenter(0, 0, bounds, 1, 1400, 900, 0);
  assert.equal(oversized.x, 500);
  assert.equal(oversized.y, 300);
  assert.ok(
    Math.abs(geometry.coverScale(bounds, 400, 300, 0) - Math.max(400 / 1000, 300 / 600)) < 1e-9
  );
  assert.ok(
    Math.abs(
      geometry.coverScale(bounds, 400, 300, Math.PI / 2) - Math.max(400 / 600, 300 / 1000)
    ) < 1e-9
  );
});

test('neural network shapes, determinism, and output ranges', () => {
  const { Racer, config } = setup();
  const sizes = Racer.nn.layerSizes(config);
  assert.deepEqual(Array.from(sizes), [12, 16, 12, 3]);
  assert.equal(Racer.nn.inputSize(config), 12);
  assert.ok(Racer.nn.genomeLength(sizes) > 0);

  const genome = Racer.nn.randomGenome(sizes, Racer.math.mulberry32(5));
  const genome2 = Racer.nn.randomGenome(sizes, Racer.math.mulberry32(5));
  assert.deepEqual(Array.from(genome), Array.from(genome2));

  const net = Racer.nn.buildNet(sizes, genome);
  const input = new Float32Array(12);
  const outA = Array.from(Racer.nn.forward(net, input));
  const outB = Array.from(Racer.nn.forward(net, input));
  assert.equal(outA.length, 3);
  assert.deepEqual(outA, outB);
  for (const value of outA) assert.ok(Number.isFinite(value));

  const actions = Racer.nn.actionsFromOutput(outA);
  assert.ok(actions.steer >= -1 && actions.steer <= 1);
  assert.ok(actions.throttle >= 0 && actions.throttle <= 1);
  assert.ok(actions.brake >= 0 && actions.brake <= 1);
});

test('car spawns inside the track with bounded sensors and accelerates', () => {
  const { Racer, config, track } = setup();
  const car = Racer.spawnCar(track, config);
  assert.equal(car.sensors.length, config.sensors.anglesDeg.length);
  for (const d of car.sensors) {
    assert.ok(d > 0 && d <= config.sensors.range, `sensor ${d}`);
  }
  assert.equal(car.maxProgress, 0);

  for (let i = 0; i < 60; i++) {
    car.sense();
    car.update({ steer: 0, throttle: 1, brake: 0 }, config.sim.dt);
  }
  assert.ok(car.alive, `car died: ${car.reason}`);
  assert.ok(car.speed > 20, `speed ${car.speed}`);
  assert.ok(car.maxProgress > 10, `progress ${car.maxProgress}`);
});

test('slippery front-driven car drifts when cornering too fast', () => {
  const { Racer, config } = setup();
  const track = {
    startX: 0,
    startY: 0,
    startHeading: 0,
    startIndex: 0,
    totalLength: 100000,
    raycast: () => config.sensors.range,
    collisionAt: () => null,
    nearest: (x, y) => ({ index: 0, progress: x, lateral: y }),
    tangentX: [1],
    tangentY: [0],
    halfWidths: [100],
    halfWidth: 100
  };

  function corner(speed, steerRad, grip) {
    const local = JSON.parse(JSON.stringify(config));
    local.car.surfaceGrip = grip;
    const car = Racer.spawnCar(track, local);
    car.speed = speed;
    car.vx = speed;
    let maxSlip = 0;
    for (let i = 0; i < 45; i++) {
      car.update(
        { steer: steerRad / local.car.maxSteer, throttle: 0, brake: 0 },
        local.sim.dt
      );
      maxSlip = Math.max(maxSlip, Math.abs(car.slipAngle));
    }
    return { car, maxSlip };
  }

  const grip = config.car.surfaceGrip;
  const slow = corner(80, 0.15, grip);
  const fast = corner(300, config.car.maxSteer, grip);
  const grippy = corner(300, config.car.maxSteer, 1.2);

  assert.ok(Math.abs(slow.car.slipAngle) < 0.15, `slow slip ${slow.car.slipAngle}`);
  assert.ok(fast.maxSlip > 0.25, `fast max slip ${fast.maxSlip}`);
  assert.ok(Math.abs(fast.car.slipAngle) > 0.2, `sustained fast slip ${fast.car.slipAngle}`);
  assert.ok(fast.car.speed > 80, `fast car should keep sliding speed ${fast.car.speed}`);
  assert.ok(
    Math.abs(grippy.car.slipAngle) < Math.abs(fast.car.slipAngle) * 0.5,
    `grippy slip ${grippy.car.slipAngle} vs slippery ${fast.car.slipAngle}`
  );
});

test('releasing steering settles yaw instead of spinning into a U-turn', () => {
  const { Racer, config } = setup();
  const track = {
    startX: 0,
    startY: 0,
    startHeading: 0,
    startIndex: 0,
    totalLength: 100000,
    raycast: () => config.sensors.range,
    collisionAt: () => null,
    nearest: (x, y) => ({ index: 0, progress: x, lateral: y }),
    tangentX: [1],
    tangentY: [0],
    halfWidths: [100],
    halfWidth: 100
  };
  const car = Racer.spawnCar(track, config);
  car.vx = 280;
  car.speed = 280;
  for (let i = 0; i < 48; i++) {
    car.update({ steer: 1, throttle: 1, brake: 0 }, config.sim.dt);
  }
  const settledHeading = car.heading;
  const turnSlip = Math.abs(car.slipAngle);
  assert.ok(turnSlip > 0.15, `turn should slide before release, slip ${turnSlip}`);

  let extraHeading = 0;
  let previous = car.heading;
  for (let i = 0; i < 90; i++) {
    car.update({ steer: 0, throttle: 1, brake: 0 }, config.sim.dt);
    extraHeading += Math.atan2(
      Math.sin(car.heading - previous),
      Math.cos(car.heading - previous)
    );
    previous = car.heading;
  }
  assert.ok(
    Math.abs(extraHeading) < 0.35,
    `released car should not keep rotating: ${extraHeading}`
  );
  assert.ok(Math.abs(car.heading - settledHeading) < 0.35);
  assert.ok(Math.hypot(car.vx, car.vy) > 150, 'car should keep sliding momentum after release');
});

test('low track grip still accelerates but slides when turning', () => {
  const { Racer, config } = setup();
  const track = {
    startX: 0,
    startY: 0,
    startHeading: 0,
    startIndex: 0,
    totalLength: 100000,
    raycast: () => config.sensors.range,
    collisionAt: () => null,
    nearest: (x, y) => ({ index: 0, progress: x, lateral: y }),
    tangentX: [1],
    tangentY: [0],
    halfWidths: [100],
    halfWidth: 100
  };
  const local = JSON.parse(JSON.stringify(config));
  local.car.surfaceGrip = 0.15;
  const car = Racer.spawnCar(track, local);
  for (let i = 0; i < 60; i++) {
    car.update({ steer: 0, throttle: 1, brake: 0 }, local.sim.dt);
  }
  assert.ok(car.speed > 100, `low grip acceleration speed ${car.speed}`);
  assert.ok(car.x > 40, `low grip distance ${car.x}`);

  car.vx = Math.max(car.vx, 180);
  car.speed = car.vx;
  let maxSlip = 0;
  for (let i = 0; i < 36; i++) {
    car.update({ steer: 1, throttle: 1, brake: 0 }, local.sim.dt);
    maxSlip = Math.max(maxSlip, Math.abs(car.slipAngle));
  }
  assert.ok(maxSlip > 0.2, `low grip corner slide ${maxSlip}`);
});

test('front-wheel torque accelerates the car without spinning in place', () => {
  const { Racer, config } = setup();
  const track = {
    startX: 0,
    startY: 0,
    startHeading: 0,
    startIndex: 0,
    totalLength: 100000,
    raycast: () => config.sensors.range,
    collisionAt: () => null,
    nearest: (x, y) => ({ index: 0, progress: x, lateral: y }),
    tangentX: [1],
    tangentY: [0],
    halfWidths: [100],
    halfWidth: 100
  };
  const car = Racer.spawnCar(track, config);
  for (let i = 0; i < 30; i++) {
    car.update({ steer: 1, throttle: 0, brake: 0 }, config.sim.dt);
  }
  assert.ok(Math.abs(car.heading) < 1e-6, 'steering at rest must not spin the car');
  assert.equal(car.speed, 0);
  for (let i = 0; i < 60; i++) {
    car.update({ steer: 0, throttle: 1, brake: 0 }, config.sim.dt);
  }
  assert.ok(car.speed > 50, `speed ${car.speed}`);
  assert.ok(car.x > 20, `distance ${car.x}`);
  assert.ok(Math.abs(car.heading) < 0.05, `heading ${car.heading}`);
});

test('hard braking locks the tires, slides in corners, and leaves skid marks', () => {
  const { Racer, config } = setup();
  const track = {
    startX: 0,
    startY: 0,
    startHeading: 0,
    startIndex: 0,
    totalLength: 100000,
    raycast: () => config.sensors.range,
    collisionAt: () => null,
    nearest: (x, y) => ({ index: 0, progress: x, lateral: y }),
    tangentX: [1],
    tangentY: [0],
    halfWidths: [100],
    halfWidth: 100
  };

  const straight = Racer.spawnCar(track, config);
  straight.vx = 220;
  straight.speed = 220;
  const straightMarks = Racer.createSkidMarks(config);
  const straightState = {
    track,
    cars: [straight],
    runToken: 1,
    dtSim: config.sim.dt
  };
  straightMarks.update(straightState);
  let maxLock = 0;
  for (let i = 0; i < 15; i++) {
    straight.update({ steer: 0, throttle: 0, brake: 1 }, config.sim.dt);
    maxLock = Math.max(maxLock, straight.locked);
    straightMarks.update(straightState);
  }
  assert.ok(maxLock > 0.7, `lock amount ${maxLock}`);
  assert.ok(straight.speed < 200, 'braking should still slow the car');
  assert.ok(straightMarks.count() > 0, 'locked straight braking should leave marks');

  const corner = Racer.spawnCar(track, config);
  corner.vx = 280;
  corner.speed = 280;
  const cornerMarks = Racer.createSkidMarks(config);
  const cornerState = { track, cars: [corner], runToken: 2, dtSim: config.sim.dt };
  cornerMarks.update(cornerState);
  let maxBody = 0;
  let maxCornerLock = 0;
  for (let i = 0; i < 36; i++) {
    corner.update({ steer: 1, throttle: 0, brake: 1 }, config.sim.dt);
    maxBody = Math.max(maxBody, Math.abs(corner.slipAngle));
    maxCornerLock = Math.max(maxCornerLock, corner.locked);
    cornerMarks.update(cornerState);
  }
  assert.ok(maxCornerLock > 0.7, `corner lock ${maxCornerLock}`);
  assert.ok(maxBody > 0.25, `braking slide ${maxBody}`);
  assert.ok(cornerMarks.count() > 0, 'braking slide should leave marks');
});

test('skid marks record drifting tires, persist, fade, and reset', () => {
  const { Racer, config } = setup();
  const marks = Racer.createSkidMarks(config);
  const track = {};
  const car = {
    x: 0,
    y: 0,
    heading: 0,
    alive: true,
    finished: false,
    slipAngle: 0.4,
    vx: 200,
    vy: 40,
    steer: 0
  };
  const state = { track, cars: [car], runToken: 1, dtSim: config.sim.dt };

  marks.update(state);
  assert.equal(marks.count(), 0, 'first contact only establishes a trail origin');

  car.x = 10;
  marks.update(state);
  assert.equal(marks.count(), 2, 'both front tires should leave marks');
  const seg = marks.segments()[0];
  assert.ok(seg.width > 1, `width ${seg.width}`);
  assert.ok(seg.alpha > 0.2, `alpha ${seg.alpha}`);

  marks.update({ track, cars: [], runToken: 1, dtSim: 0 });
  assert.equal(marks.count(), 2, 'marks should remain after the car disappears');

  car.slipAngle = 0.02;
  car.x = 20;
  marks.update(state);
  assert.equal(marks.count(), 2, 'grippy driving should not add marks');

  car.slipAngle = 0.4;
  marks.update(state);
  assert.equal(marks.count(), 2, 'new drift starts a fresh trail');
  car.x = 30;
  marks.update(state);
  assert.equal(marks.count(), 4);

  marks.update({ track, cars: [], runToken: 1, dtSim: 100 });
  assert.equal(marks.count(), 0, 'marks should fade after their lifetime');

  car.x = 40;
  marks.update(state);
  car.x = 50;
  marks.update(state);
  assert.ok(marks.count() > 0);
  marks.update({ track, cars: [], runToken: 2, dtSim: 0 });
  assert.equal(marks.count(), 0, 'new run clears marks');

  const tireMarks = Racer.createSkidMarks(config);
  const cornerCar = {
    x: 0,
    y: 0,
    heading: 0,
    alive: true,
    finished: false,
    slipAngle: 0.02,
    frontSlip: 0.05,
    rearSlip: 0.18,
    vx: 140,
    vy: 2,
    yawRate: 1.5,
    steer: 0
  };
  const cornerState = { track, cars: [cornerCar], runToken: 3, dtSim: config.sim.dt };
  tireMarks.update(cornerState);
  cornerCar.x = 10;
  tireMarks.update(cornerState);
  assert.equal(tireMarks.count(), 2, 'tire slip should emit marks even with low body slip');

  const slowMarks = Racer.createSkidMarks(config);
  const slowCar = Object.assign({}, cornerCar, {
    x: 0,
    slipAngle: 0.4,
    rearSlip: 0.4,
    vx: 40,
    vy: 30,
    yawRate: 0
  });
  const slowState = { track, cars: [slowCar], runToken: 4, dtSim: config.sim.dt };
  slowMarks.update(slowState);
  slowCar.x = 5;
  slowMarks.update(slowState);
  assert.equal(slowMarks.count(), 0, 'slow launch wiggles should not leave marks');
});

test('skid marks batch strokes and cull segments outside the camera view', () => {
  const { Racer, config } = setup();
  const marks = Racer.createSkidMarks(config);
  const track = {};
  const car = {
    x: 0,
    y: 0,
    heading: 0,
    alive: true,
    finished: false,
    slipAngle: 0.4,
    vx: 200,
    vy: 40,
    steer: 0
  };
  const state = { track, cars: [car], runToken: 1, dtSim: config.sim.dt };
  marks.update(state);
  for (let i = 0; i < 300; i++) {
    car.x += 10;
    marks.update(state);
  }
  const total = marks.count();
  assert.ok(total >= 590, `expected many segments, got ${total}`);

  function makeContext() {
    return {
      strokeStyle: '',
      lineWidth: 0,
      lineCap: '',
      strokes: 0,
      moves: 0,
      lines: 0,
      paths: 0,
      save() {},
      restore() {},
      beginPath() {
        this.paths++;
      },
      moveTo() {
        this.moves++;
      },
      lineTo() {
        this.lines++;
      },
      stroke() {
        this.strokes++;
        this.lastStyle = this.strokeStyle;
        this.lastWidth = this.lineWidth;
      }
    };
  }

  const full = makeContext();
  marks.draw(full);
  assert.ok(full.strokes <= 30, `expected batched strokes, got ${full.strokes}`);
  assert.ok(full.moves >= total, `expected all ${total} segments drawn`);
  assert.equal(full.lines, full.moves);
  assert.match(full.lastStyle, /^rgba\(6, 8, 11, 0\.\d+\)$/);

  const near = makeContext();
  marks.draw(near, { centerX: 0, centerY: 0, viewW: 200, viewH: 200, scale: 1 });
  assert.ok(near.strokes > 0, 'nearby marks should still draw');
  assert.ok(near.strokes <= 30, `expected batched strokes, got ${near.strokes}`);
  assert.ok(near.moves < total / 4, `expected culling, drew ${near.moves}/${total}`);

  const far = makeContext();
  marks.draw(far, { centerX: 99999, centerY: 99999, viewW: 200, viewH: 200, scale: 1 });
  assert.equal(far.strokes, 0);
  assert.equal(far.moves, 0);
});

test('skid marks trim tire contacts to the track boundary', () => {
  const { Racer, config } = setup();
  const marks = Racer.createSkidMarks(config);
  const track = {
    normalX: [1],
    normalY: [0],
    nearest(px) {
      return { index: 0, lateral: px, halfWidth: 5 };
    }
  };
  const car = {
    x: -5,
    y: 0,
    heading: 0,
    alive: true,
    finished: false,
    slipAngle: 0.4,
    vx: 200,
    vy: 40,
    steer: 0
  };
  const state = { track, cars: [car], runToken: 1, dtSim: config.sim.dt };
  marks.update(state);
  car.x = 5;
  marks.update(state);
  assert.equal(marks.count(), 2);
  for (const seg of marks.segments()) {
    assert.ok(seg.x1 <= 4.5001, `start x ${seg.x1}`);
    assert.ok(seg.x2 <= 4.5001, `end x ${seg.x2}`);
  }
});

test('episode results are deterministic for the same genomes', () => {
  const { Racer, config, track } = setup();
  const sizes = Racer.nn.layerSizes(config);
  const genomes = [
    Racer.nn.randomGenome(sizes, Racer.math.mulberry32(11)),
    Racer.nn.randomGenome(sizes, Racer.math.mulberry32(12))
  ];

  function run() {
    const ep = Racer.episode.createEpisode({ track, config, genomes, generation: 0, maxSteps: 90 });
    while (!ep.done) ep.tick(10);
    return ep.finish().map((r) => ({ fitness: r.fitness, laps: r.laps, time: r.time }));
  }

  assert.deepEqual(run(), run());
});

test('genetic algorithm breeds and is reproducible', () => {
  const { Racer, config, track } = setup();
  config.ga.population = 16;
  config.ga.elite = 2;
  config.ga.tournament = 3;
  config.sim.maxSeconds = 6;

  const a = Racer.createEvolver({ config, track, seed: 4242 });
  const b = Racer.createEvolver({ config, track, seed: 4242 });

  const firstA = a.runGeneration();
  const firstB = b.runGeneration();
  assert.equal(firstA.bestFitness, firstB.bestFitness);
  assert.equal(firstA.meanFitness, firstB.meanFitness);
  assert.deepEqual(Array.from(firstA.bestGenome), Array.from(firstB.bestGenome));

  a.runGeneration();
  a.runGeneration();
  assert.equal(a.generation, 3);
  assert.equal(a.history.length, 3);
  assert.equal(a.population.length, config.ga.population);
  assert.ok(a.bestEverFitness >= 0);
  assert.ok(a.getStats().bestEverGenome.length > 0);
});

test('harness exposes cached leader brain activations', () => {
  const { Racer, config, track } = setup();
  const harness = Racer.createHarness({
    config,
    track,
    renderer: { draw() { return {}; } },
    render: false
  });
  harness.resetEvolution(123);
  harness.startGeneration();
  harness.tick(30);

  const brain = harness.getLeaderBrain();
  assert.ok(brain, 'expected a leader brain');
  assert.equal(brain.index, harness.state.leaderIndex);
  assert.deepEqual(Array.from(brain.sizes), [12, 16, 12, 3]);
  assert.equal(brain.labels.length, 12);
  assert.equal(brain.layers.length, 4);
  assert.equal(brain.inputs.length, 12);
  assert.deepEqual(Array.from(brain.layers, (layer) => layer.values.length), [12, 16, 12, 3]);
  assert.deepEqual(Array.from(brain.weights, (weights) => weights.length), [192, 192, 36]);
  assert.deepEqual(Array.from(brain.biases, (biases) => biases.length), [16, 12, 3]);
  assert.equal(brain.rawOutputs.length, 3);
  assert.ok(brain.actions.steer >= -1 && brain.actions.steer <= 1);
  assert.ok(brain.actions.throttle >= 0 && brain.actions.throttle <= 1);
  assert.ok(brain.actions.brake >= 0 && brain.actions.brake <= 1);
  for (const layer of brain.layers) {
    for (const value of layer.values) assert.ok(Number.isFinite(value));
  }
  assert.equal(harness.getLeaderBrain(), brain, 'brain should be cached between forward passes');

  harness.tick(2);
  const next = harness.getLeaderBrain();
  assert.notEqual(next, brain);
  assert.ok(next.decisionStep > brain.decisionStep || next.index !== brain.index);

  harness.completeActive();
  const stale = harness.getLeaderBrain();
  assert.ok(stale);
  assert.equal(stale.stale, true);
});
test('track defaults use standard run durations', () => {
  const R = loadRacer();
  assert.ok(Array.isArray(R.config.sim.runDurations));
  for (const def of R.trackDefs) {
    assert.ok(
      R.config.sim.runDurations.includes(def.maxSeconds),
      `${def.id} maxSeconds ${def.maxSeconds} is not a standard duration`
    );
  }
});

test('track definitions build with variable widths and bales', () => {  const R = loadRacer();
  assert.equal(R.trackDefs.length, 9);
  const lengths = {};
  for (const def of R.trackDefs) {
    const track = R.buildTrack(def);
    assert.equal(track.id, def.id);
    assert.ok(track.totalLength > 2000, `${def.id} length ${track.totalLength}`);
    assert.equal(track.warnings.length, 0, track.warnings.join('; '));
    lengths[def.id] = track.totalLength;
  }

  const narrows = R.buildTrack(R.getTrackDef('narrows'));
  assert.ok(narrows.minWidth <= 50, `narrows min ${narrows.minWidth}`);
  assert.ok(narrows.maxWidth >= 110, `narrows max ${narrows.maxWidth}`);

  const narrowIndex = narrows.halfWidths.indexOf(Math.min(...Array.from(narrows.halfWidths)));
  const half = narrows.halfWidths[narrowIndex];
  const sideA = narrows.raycast(
    narrows.cx[narrowIndex],
    narrows.cy[narrowIndex],
    narrows.normalX[narrowIndex],
    narrows.normalY[narrowIndex],
    500
  );
  const sideB = narrows.raycast(
    narrows.cx[narrowIndex],
    narrows.cy[narrowIndex],
    -narrows.normalX[narrowIndex],
    -narrows.normalY[narrowIndex],
    500
  );
  assert.ok(Math.abs(Math.min(sideA, sideB) - half) < 8, `narrow side ${sideA}/${sideB} half ${half}`);

  const baleTrack = R.buildTrack(R.getTrackDef('bale-run'));
  assert.ok(baleTrack.baleCount >= 20);
  const bale = baleTrack.bales[0];
  const collision = baleTrack.collisionAt(bale.x, bale.y, 6);
  assert.ok(collision);
  assert.equal(collision.type, 'bale');

  const originX = bale.x - Math.cos(bale.angle) * 90;
  const originY = bale.y - Math.sin(bale.angle) * 90;
  const dx = (bale.x - originX) / 90;
  const dy = (bale.y - originY) / 90;
  const hit = baleTrack.raycast(originX, originY, dx, dy, 200);
  assert.ok(hit > 0 && hit < 95, `bale ray ${hit}`);
});

test('kaleidoscope track coils with six-fold symmetry and clear lanes', () => {
  const R = loadRacer();
  const def = R.getTrackDef('kaleidoscope');
  assert.ok(def, 'kaleidoscope track definition exists');
  assert.equal(def.name, 'Kaleidoscope');
  assert.equal(def.widths.length, def.controlPoints.length);

  const points = def.controlPoints;
  let cx = 0;
  let cy = 0;
  for (const [x, y] of points) {
    cx += x;
    cy += y;
  }
  cx /= points.length;
  cy /= points.length;

  const lookup = new Map();
  for (let i = 0; i < points.length; i++) {
    const key = `${points[i][0].toFixed(2)},${points[i][1].toFixed(2)}`;
    lookup.set(key, def.widths[i]);
  }
  const turn = (Math.PI * 2) / 6;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  for (let i = 0; i < points.length; i++) {
    const x = cx + (points[i][0] - cx) * cos - (points[i][1] - cy) * sin;
    const y = cy + (points[i][0] - cx) * sin + (points[i][1] - cy) * cos;
    const key = `${x.toFixed(2)},${y.toFixed(2)}`;
    assert.ok(lookup.has(key), `control point ${i} lacks a 60-degree rotation mate`);
    assert.equal(lookup.get(key), def.widths[i]);
  }

  const track = R.buildTrack(def);
  assert.ok(track.totalLength > 6000 && track.totalLength < 6500, `length ${track.totalLength}`);
  assert.ok(track.minWidth >= 50 && track.maxWidth <= 66);
  const spanX = track.bounds.maxX - track.bounds.minX;
  const spanY = track.bounds.maxY - track.bounds.minY;
  assert.ok(spanX > 1000 && spanX < 1300 && spanY > 1000 && spanY < 1300);

  // Check that non-neighbouring parts of the ribbon never get close enough
  // for their walls to overlap or pinch off a lane.
  const cellSize = 80;
  const stride = 4;
  const grid = new Map();
  let minClearance = Infinity;
  for (let i = 0; i < track.count; i += stride) {
    const gx = Math.floor(track.cx[i] / cellSize);
    const gy = Math.floor(track.cy[i] / cellSize);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = grid.get(`${gx + dx},${gy + dy}`);
        if (!bucket) continue;
        for (const k of bucket) {
          const steps = Math.abs(i - k);
          const arc = (Math.min(steps, track.count - steps) / track.count) * track.totalLength;
          if (arc < 240) continue;
          const dist = Math.hypot(track.cx[i] - track.cx[k], track.cy[i] - track.cy[k]);
          const clearance = dist - track.halfWidths[i] - track.halfWidths[k];
          if (clearance < minClearance) minClearance = clearance;
        }
      }
    }
    const key = `${gx},${gy}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(i);
  }
  assert.ok(minClearance > 4, `minimum wall clearance ${minClearance}`);
});

test('evolver seeds from provided genomes with pad and truncate', () => {
  const { Racer, config, track } = setup();
  const sizes = Racer.nn.layerSizes(config);
  const rng = Racer.math.mulberry32(11);
  const seedGenomes = [
    Racer.nn.randomGenome(sizes, rng),
    Racer.nn.randomGenome(sizes, rng),
    Racer.nn.randomGenome(sizes, rng)
  ];

  config.ga.population = 4;
  const seeded = Racer.createEvolver({ config, track, seed: 1, genomes: seedGenomes });
  assert.equal(seeded.population.length, 4);
  for (let i = 0; i < seedGenomes.length; i++) {
    assert.deepEqual(Array.from(seeded.population[i]), Array.from(seedGenomes[i]));
  }

  config.ga.population = 2;
  const truncated = Racer.createEvolver({ config, track, seed: 1, genomes: seedGenomes });
  assert.equal(truncated.population.length, 2);

  config.ga.population = 4;
  const asArrays = seedGenomes.map((genome) => Array.from(genome));
  const fromArrays = Racer.createEvolver({ config, track, seed: 1, genomes: asArrays });
  assert.ok(ArrayBuffer.isView(fromArrays.population[0]));
  assert.equal(fromArrays.population[0].constructor.BYTES_PER_ELEMENT, 4);
  assert.deepEqual(Array.from(fromArrays.population[0]), Array.from(seedGenomes[0]));
});

test('harness exports and imports a population without carrying across tracks', () => {
  const { Racer, config, track } = setup();
  config.ga.population = 6;
  const harness = Racer.createHarness({
    config,
    track,
    renderer: { draw() { return {}; } },
    render: false
  });

  harness.resetEvolution(99);
  const payload = harness.exportPopulation();
  assert.equal(payload.kind, 'racer-population');
  assert.equal(payload.population.length, 6);
  assert.equal(payload.population[0].length, Racer.nn.genomeLength(Racer.nn.layerSizes(config)));
  const first = payload.population[0].slice(0, 5);

  const info = harness.importPopulation(payload);
  assert.equal(info.count, 6);
  assert.equal(harness.state.gen, 0);
  assert.deepEqual(harness.getPopulation()[0].slice(0, 5), first);

  harness.setTimeLimit(12);
  harness.setTrackById('narrows');
  assert.equal(harness.track.id, 'narrows');
  assert.equal(harness.state.timeLimitSeconds, undefined);
  assert.notDeepEqual(harness.getPopulation()[0].slice(0, 5), first);

  const bad = Object.assign({}, payload, { sizes: [1, 2, 3] });
  assert.throws(() => harness.importPopulation(bad), /incompatible/);
});

test('episode time limits support overrides and unlimited laps', () => {
  const { Racer, config, track } = setup();
  const sizes = Racer.nn.layerSizes(config);
  const genomes = [Racer.nn.randomGenome(sizes, Racer.math.mulberry32(3))];
  const dt = config.sim.dt;

  const timed = Racer.episode.createEpisode({ track, config, genomes, maxSeconds: 3 });
  assert.equal(timed.maxSteps, Math.round(3 / dt));
  assert.equal(timed.unlimited, false);

  const unlimited = Racer.episode.createEpisode({
    track,
    config,
    genomes,
    maxSeconds: null,
    lapLimit: 2
  });
  assert.equal(unlimited.maxSteps, Infinity);
  assert.equal(unlimited.lapLimit, 2);
  assert.equal(unlimited.unlimited, true);

  const fallback = Racer.episode.createEpisode({ track, config, genomes });
  assert.equal(
    fallback.maxSteps,
    Math.round((track.maxSeconds || config.sim.maxSeconds) / dt)
  );
});

test('unlimited episode finishes cars at the lap limit', () => {
  const { Racer, config, track } = setup();
  const sizes = Racer.nn.layerSizes(config);
  const genomes = [Racer.nn.randomGenome(sizes, Racer.math.mulberry32(4))];
  const episode = Racer.episode.createEpisode({
    track,
    config,
    genomes,
    maxSeconds: null,
    lapLimit: 2
  });

  episode.cars[0].maxProgress = track.totalLength * 2;
  episode.tick(1);
  assert.equal(episode.cars[0].finished, true);
  episode.tick(1);
  assert.equal(episode.done, true);
});
test('network input toggles filter inputs in stable order', () => {
  const { Racer, config, track } = setup();
  assert.equal(Racer.nn.inputSize(config), 12);
  assert.deepEqual(
    Array.from(Racer.nn.inputSpecs(config), (spec) => spec.key),
    ['ray:0', 'ray:1', 'ray:2', 'ray:3', 'ray:4', 'ray:5', 'ray:6', 'speed', 'sin', 'cos', 'lateral', 'steer']
  );

  config.nn.inputs.rays[0] = false;
  config.nn.inputs.speed = false;
  config.nn.inputs.heading = false;
  assert.equal(Racer.nn.inputSize(config), 8);
  assert.deepEqual(Array.from(Racer.nn.layerSizes(config)), [8, 16, 12, 3]);
  assert.deepEqual(
    Array.from(Racer.nn.inputSpecs(config), (spec) => spec.label),
    ['-40°', '-15°', '0°', '+15°', '+40°', '+70°', 'lateral', 'steer']
  );
  assert.deepEqual(
    Array.from(Racer.nn.inputSpecs(config), (spec) => spec.signed),
    [false, false, false, false, false, false, true, true]
  );

  const car = Racer.spawnCar(track, config);
  car.sense();
  car.speed = 170;
  car.steer = config.car.maxSteer * 0.5;
  const out = new Float32Array(Racer.nn.inputSize(config));
  Racer.nn.buildInputs(car, track, config, out);
  for (let i = 0; i < 6; i++) {
    const sensorIndex = i + 1;
    assert.ok(Math.abs(out[i] - Math.min(1, car.sensors[sensorIndex] / config.sensors.range)) < 1e-6);
  }
  assert.ok(Math.abs(out[6] - car.lateral / track.halfWidths[car.lastIndex]) < 1e-6);
  assert.ok(Math.abs(out[7] - 0.5) < 1e-6);
});

test('hidden activation choices and shape changes change network behavior', () => {
  const { Racer, config, track } = setup();
  const sizes = [Racer.nn.inputSize(config), 5, 3];
  const genome = Racer.nn.randomGenome(sizes, Racer.math.mulberry32(77));
  const net = Racer.nn.buildNet(sizes, genome);
  const input = new Float32Array(sizes[0]);
  for (let i = 0; i < input.length; i++) input[i] = (i + 1) / input.length - 0.5;

  Racer.nn.forward(net, input, config);
  const tanhOut = Array.from(net.acts[2]);
  config.nn.hiddenActivation = 'relu';
  Racer.nn.forward(net, input, config);
  const reluOut = Array.from(net.acts[2]);
  for (const value of net.acts[1]) assert.ok(value >= 0, `relu hidden ${value}`);
  assert.notDeepEqual(reluOut, tanhOut);

  const harness = Racer.createHarness({
    config,
    track,
    renderer: { draw() { return {}; } },
    render: false
  });
  harness.applyTuning({
    ga: { population: 10 },
    nn: { hidden: [4, 3, 2], hiddenActivation: 'sigmoid' },
    sensors: { range: 240 }
  });
  assert.deepEqual(Array.from(config.nn.hidden), [4, 3, 2]);
  assert.equal(config.nn.hiddenActivation, 'sigmoid');
  assert.equal(Racer.nn.layerSizes(config).length, 5);
  assert.equal(harness.getPopulation().length, 10);
  assert.equal(
    harness.getPopulation()[0].length,
    Racer.nn.genomeLength(Racer.nn.layerSizes(config))
  );
  const before = harness.evolver;
  const result = harness.applyTuning({ ga: { mutationRate: 0.2 }, car: { maxSpeed: 260 } });
  assert.equal(result.restarted, false);
  assert.equal(harness.evolver, before);
  assert.equal(config.ga.mutationRate, 0.2);
  assert.equal(config.car.maxSpeed, 260);

  const restarted = harness.applyTuning({ nn: { hidden: [6, 5] } });
  assert.equal(restarted.restarted, true);
  assert.equal(harness.state.gen, 0);
  assert.notEqual(harness.evolver, before);
  assert.equal(harness.getPopulation().length, 10);
  assert.equal(
    harness.getPopulation()[0].length,
    Racer.nn.genomeLength(Racer.nn.layerSizes(config))
  );
});

test('tuning clamps values and refuses to disable every input', () => {
  const { Racer, config, track } = setup();
  config.ga.population = 4;
  const harness = Racer.createHarness({
    config,
    track,
    renderer: { draw() { return {}; } },
    render: false
  });
  const clamped = harness.applyTuning({
    ga: {
      population: 1,
      elite: 99,
      tournament: 0,
      mutationRate: 9,
      mutationSigma: -2,
      resetRate: 9
    },
    nn: { hidden: [0], hiddenActivation: 'bogus' },
    sensors: { range: 9999 },
    sim: { decisionEvery: 0 },
    car: { maxSpeed: 99999, maxSteer: 100, surfaceGrip: 99 }
  });
  const ranges = Racer.tuning.ranges;
  assert.equal(config.ga.population, ranges.population[0]);
  assert.ok(config.ga.elite <= config.ga.population);
  assert.equal(config.ga.tournament, ranges.tournament[0]);
  assert.equal(config.ga.mutationRate, ranges.mutationRate[1]);
  assert.equal(config.ga.mutationSigma, ranges.mutationSigma[0]);
  assert.equal(config.ga.resetRate, ranges.resetRate[1]);
  assert.equal(config.nn.hidden.length, ranges.hiddenDepth[0]);
  assert.equal(config.nn.hidden[0], ranges.hiddenWidth[0]);
  assert.notEqual(config.nn.hiddenActivation, 'bogus');
  assert.equal(config.sensors.range, ranges.sensorsRange[1]);
  assert.equal(config.sim.decisionEvery, ranges.decisionEvery[0]);
  assert.equal(config.car.maxSpeed, ranges.maxSpeed[1]);
  assert.ok(Math.abs(config.car.maxSteer - (ranges.maxSteerDeg[1] * Math.PI) / 180) < 1e-9);
  assert.equal(config.car.surfaceGrip, ranges.surfaceGrip[1]);
  assert.equal(clamped.restarted, true);

  harness.applyTuning({
    nn: {
      inputs: { rays: [false, false, false, false, false, false, false], speed: false, heading: false, lateral: false, steer: true }
    }
  });
  const keysBefore = Racer.nn.inputSpecs(config).map((spec) => spec.key);
  assert.throws(
    () => harness.applyTuning({ nn: { inputs: { steer: false } } }),
    /At least one network input/
  );
  assert.deepEqual(Racer.nn.inputSpecs(config).map((spec) => spec.key), keysBefore);
  assert.equal(config.nn.inputs.steer, true);
});

test('crossover toggle off keeps offspring as mutated parent clones', () => {
  const { Racer, config, track } = setup();
  config.ga.population = 4;
  config.ga.elite = 0;
  config.ga.crossover = false;
  config.ga.mutationRate = 0;
  config.ga.resetRate = 0;
  const sizes = Racer.nn.layerSizes(config);
  const seeds = [];
  for (let k = 0; k < 4; k++) {
    const genome = new Float32Array(Racer.nn.genomeLength(sizes));
    genome.fill(k - 1.5);
    seeds.push(genome);
  }
  const evolver = Racer.createEvolver({
    config,
    track,
    seed: 7,
    genomes: seeds,
    timeLimitSeconds: 0.15
  });
  evolver.runGeneration();
  const allowed = seeds.map((genome) => genome[0]);
  for (const genome of evolver.population) {
    assert.ok(allowed.includes(genome[0]), `unexpected gene ${genome[0]}`);
    for (const value of genome) assert.equal(value, genome[0]);
  }
});

test('saved populations validate the enabled input layout', () => {
  const { Racer, config, track } = setup();
  config.ga.population = 4;
  const harness = Racer.createHarness({
    config,
    track,
    renderer: { draw() { return {}; } },
    render: false
  });
  harness.resetEvolution(55);
  const payload = harness.exportPopulation();
  assert.ok(Array.isArray(payload.inputKeys));
  assert.equal(payload.inputKeys.length, 12);
  assert.equal(payload.inputKeys[0], 'ray:0');

  harness.importPopulation(payload);
  harness.applyTuning({ nn: { inputs: { rays: [false, true, true, true, true, true, true] } } });
  const sameCountPayload = Object.assign({}, payload, {
    population: payload.population.map((genome) => genome.slice(0, -1))
  });
  assert.throws(() => harness.importPopulation(sameCountPayload), /incompatible/);
  harness.resetTuning();
  const noKeys = Object.assign({}, payload);
  delete noKeys.inputKeys;
  assert.doesNotThrow(() => harness.importPopulation(noKeys));
});

test('reset and randomize tuning stay inside ranges and restore defaults', () => {
  const { Racer, config, track } = setup();
  config.ga.population = 10;
  const harness = Racer.createHarness({
    config,
    track,
    renderer: { draw() { return {}; } },
    render: false
  });
  const defaults = harness.getTuning();
  const random = harness.randomizeTuning(Racer.math.mulberry32(123));
  assert.equal(random.restarted, true);
  const tuning = harness.getTuning();
  const ranges = Racer.tuning.ranges;
  assert.ok(tuning.ga.population >= ranges.population[0] && tuning.ga.population <= ranges.population[1]);
  assert.ok(tuning.ga.elite <= tuning.ga.population);
  assert.ok(tuning.nn.hidden.length >= ranges.hiddenDepth[0] && tuning.nn.hidden.length <= ranges.hiddenDepth[1]);
  for (const width of tuning.nn.hidden) {
    assert.ok(width >= ranges.hiddenWidth[0] && width <= ranges.hiddenWidth[1]);
  }
  assert.ok(Racer.tuning.hiddenActivations.includes(tuning.nn.hiddenActivation));
  const rayCount = tuning.nn.inputs.rays.filter(Boolean).length;
  assert.ok(
    rayCount + (tuning.nn.inputs.heading ? 2 : 0) + (tuning.nn.inputs.speed ? 1 : 0) +
      (tuning.nn.inputs.lateral ? 1 : 0) + (tuning.nn.inputs.steer ? 1 : 0) > 0
  );
  assert.ok(tuning.sensors.range >= ranges.sensorsRange[0] && tuning.sensors.range <= ranges.sensorsRange[1]);
  assert.ok(tuning.car.maxSpeed >= ranges.maxSpeed[0] && tuning.car.maxSpeed <= ranges.maxSpeed[1]);

  harness.resetTuning();
  const reset = harness.getTuning();
  assert.deepEqual(JSON.parse(JSON.stringify(reset)), JSON.parse(JSON.stringify(defaults)));
  assert.equal(config.nn.hiddenActivation, defaults.nn.hiddenActivation);
  assert.deepEqual(Array.from(config.nn.hidden), Array.from(defaults.nn.hidden));
});

test('live sim and car tuning applies without restarting the episode', () => {
  const { Racer, config, track } = setup();
  config.ga.population = 10;
  const harness = Racer.createHarness({
    config,
    track,
    renderer: { draw() { return {}; } },
    render: false
  });
  harness.resetEvolution(31);
  harness.startGeneration();
  harness.tick(3);
  const evolver = harness.evolver;
  const episode = harness.episode;
  const car = episode.cars[0];

  const result = harness.applyTuning({
    sensors: { range: 120 },
    sim: { decisionEvery: 1 },
    car: { maxSpeed: 200, accel: 140, brakeDecel: 400, maxSteer: 0.3 }
  });
  assert.equal(result.restarted, false);
  assert.equal(harness.evolver, evolver);
  assert.equal(harness.episode, episode);
  assert.equal(config.sensors.range, 120);
  assert.equal(config.car.maxSpeed, 200);
  car.sense();
  for (const distance of car.sensors) assert.ok(distance <= 120);

  const beforeActions = car.actions;
  episode.tick(1);
  assert.notEqual(car.actions, beforeActions, 'decision interval change should apply immediately');
  episode.tick(30);
  assert.ok(car.speed <= 200 + 1e-6);
});

test('camera follow zoom clamps and resets on new runs', () => {
  const { Racer, config, track } = setup();
  const harness = Racer.createHarness({
    config,
    track,
    renderer: { draw() { return {}; } },
    render: false
  });
  harness.resetEvolution(1);
  harness.setCameraZoom(2);
  assert.equal(harness.state.cameraZoom, 2);
  harness.zoomCamera(10);
  assert.equal(harness.state.cameraZoom, config.render.cameraFollowMaxZoom);
  harness.setCameraZoom(0.5);
  assert.equal(harness.state.cameraZoom, 1);
  harness.setCameraZoom(2.5);
  assert.equal(harness.getStats().cameraZoom, 2.5);
  harness.resetEvolution(2);
  assert.equal(harness.state.cameraZoom, 1);
  harness.setCameraZoom(3);
  harness.startManual();
  assert.equal(harness.state.cameraZoom, 1);
});

test('fit geometry supports asymmetric UI insets and rotation', () => {
  const Racer = loadRacer();
  const geometry = Racer.viewGeometry;
  const bounds = { minX: 0, minY: 0, maxX: 1000, maxY: 600 };
  const width = 800;
  const height = 600;
  const padding = 52;
  const insets = { top: 0, right: 0, bottom: 40, left: 0 };
  const frame = geometry.fitFrame(bounds, width, height, padding, 0, insets);
  const camera = {
    centerX: frame.centerX,
    centerY: frame.centerY,
    scale: frame.scale,
    rotation: 0,
    viewX: 0,
    viewY: 0,
    viewW: width,
    viewH: height
  };
  const projected = geometry.projectBounds(bounds, camera);
  assert.ok(Math.abs((projected.minX + projected.maxX) / 2 - width / 2) < 1e-6);
  assert.ok(Math.abs((projected.minY + projected.maxY) / 2 - 280) < 1e-6);
  assert.ok(projected.minY >= padding - 1e-6);
  assert.ok(projected.maxY <= height - padding - insets.bottom + 1e-6);
  assert.ok(Math.abs(projected.minY - 71.2) < 1e-6);
  assert.ok(Math.abs(projected.maxY - 488.8) < 1e-6);

  const rotatedFrame = geometry.fitFrame(bounds, width, height, padding, Math.PI / 2, insets);
  const rotatedCamera = Object.assign({}, camera, {
    centerX: rotatedFrame.centerX,
    centerY: rotatedFrame.centerY,
    scale: rotatedFrame.scale,
    rotation: Math.PI / 2
  });
  const rotatedProjected = geometry.projectBounds(bounds, rotatedCamera);
  assert.ok(Math.abs((rotatedProjected.minX + rotatedProjected.maxX) / 2 - width / 2) < 1e-6);
  assert.ok(rotatedProjected.minY >= padding - 1e-6);
  assert.ok(rotatedProjected.maxY <= height - padding - insets.bottom + 1e-6);
  assert.ok(Math.abs(rotatedProjected.minY - padding) < 1e-6);
  assert.ok(Math.abs(rotatedProjected.maxY - (height - padding - insets.bottom)) < 1e-6);

  const plain = geometry.fitFrame(bounds, width, height, padding, 0);
  assert.ok(Math.abs(plain.centerX - 500) < 1e-6);
  assert.ok(Math.abs(plain.centerY - 300) < 1e-6);
  assert.ok(Math.abs(plain.scale - geometry.fitScale(bounds, width, height, padding, 0)) < 1e-9);
});
