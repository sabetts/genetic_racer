'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { pathToFileURL } = require('url');
const { startServer } = require('../scripts/serve');

const RACER_SENSOR_RANGE = 180;
const ARTIFACTS = path.join(__dirname, '..', 'artifacts');
fs.mkdirSync(ARTIFACTS, { recursive: true });

let server;
let browser;
let baseUrl;

test.before(async () => {
  const started = await startServer({ port: 0 });
  server = started.server;
  baseUrl = started.url;
  browser = await chromium.launch();
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) server.close();
});

async function openPage(query) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.stack || error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto(`${baseUrl}/dist/dev.html${query || '?mode=headless'}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.Racer && window.Racer.ready);
  return { page, errors };
}

async function openMobilePage(options = {}) {
  const width = options.width || 390;
  const height = options.height || 844;
  const context = await browser.newContext({
    viewport: { width, height },
    screen: { width, height },
    deviceScaleFactor: options.deviceScaleFactor || 2,
    hasTouch: true,
    isMobile: true
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.stack || error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto(`${baseUrl}/dist/dev.html${options.query || '?mode=headless&ui=1'}`, {
    waitUntil: 'load'
  });
  await page.waitForFunction(() => window.Racer && window.Racer.ready);
  return { context, page, errors };
}

async function canvasStats(page) {
  return page.evaluate(() => {
    const canvas = document.getElementById('stage');
    const ctx = canvas.getContext('2d');
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const colors = new Set();
    let nonBg = 0;
    let samples = 0;
    let checksum = 0;
    for (let i = 0; i < data.length; i += 4 * 97) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      colors.add((r >> 3) + ',' + (g >> 3) + ',' + (b >> 3));
      if (r + g + b > 90) nonBg++;
      checksum = (checksum * 31 + r * 3 + g * 5 + b * 7) >>> 0;
      samples++;
    }
    return {
      width,
      height,
      colors: colors.size,
      nonBgFraction: samples ? nonBg / samples : 0,
      checksum
    };
  });
}

async function brainCanvasStats(page) {
  return page.evaluate(() => {
    const canvas = document.getElementById('brainCanvas');
    const ctx = canvas.getContext('2d');
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const colors = new Set();
    let alphaSamples = 0;
    let samples = 0;
    let checksum = 0;
    for (let i = 0; i < data.length; i += 4 * 97) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      colors.add((r >> 3) + ',' + (g >> 3) + ',' + (b >> 3));
      if (a > 0) alphaSamples++;
      checksum = (checksum * 31 + r * 3 + g * 5 + b * 7 + a * 11) >>> 0;
      samples++;
    }
    return {
      width,
      height,
      colors: colors.size,
      alphaSamples,
      alphaFraction: samples ? alphaSamples / samples : 0,
      checksum
    };
  });
}

async function minimapStats(page) {
  return page.evaluate(() => {
    const canvas = document.getElementById('minimap');
    const ctx = canvas.getContext('2d');
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const colors = new Set();
    let alphaSamples = 0;
    let samples = 0;
    let checksum = 0;
    for (let i = 0; i < data.length; i += 4 * 29) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      colors.add((r >> 3) + ',' + (g >> 3) + ',' + (b >> 3));
      if (a > 0) alphaSamples++;
      checksum = (checksum * 31 + r * 3 + g * 5 + b * 7 + a * 11) >>> 0;
      samples++;
    }
    return {
      width,
      height,
      colors: colors.size,
      alphaSamples,
      alphaFraction: samples ? alphaSamples / samples : 0,
      checksum
    };
  });
}

test('page boots headless and renders the track', async () => {
  const { page, errors } = await openPage();
  const info = await page.evaluate(() => {
    const h = Racer.harness;
    const t = h.getTrackInfo();
    return {
      ready: Racer.ready,
      headlessClass: document.body.classList.contains('headless'),
      brainDisplay: getComputedStyle(document.getElementById('brainPanel')).display,
      mapDisplay: getComputedStyle(document.getElementById('mapPanel')).display,
      brainAuto: Racer.brainView.auto,
      count: t.count,
      totalLength: t.totalLength,
      centerline: t.centerline.length,
      bounds: t.bounds,
      stats: Racer.renderer.stats,
      cars: h.getCars().length
    };
  });

  assert.equal(info.ready, true);
  assert.equal(info.headlessClass, true);
  assert.equal(info.brainDisplay, 'none');
  assert.equal(info.mapDisplay, 'none');
  assert.equal(info.brainAuto, false);
  assert.ok(info.count > 100);
  assert.ok(info.totalLength > 1000);
  assert.equal(info.centerline, info.count);
  assert.ok(info.bounds.maxX > info.bounds.minX);
  assert.ok(info.stats.width > 0 && info.stats.height > 0);
  assert.equal(info.cars, 0);

  const pixels = await canvasStats(page);
  assert.ok(pixels.colors > 25, `colors ${pixels.colors}`);
  assert.ok(pixels.nonBgFraction > 0.02, `nonBg ${pixels.nonBgFraction}`);
  await page.screenshot({ path: path.join(ARTIFACTS, 'e2e-track.png') });
  assert.deepEqual(errors, []);
  await page.close();
});

test('seeded generations are deterministic', { timeout: 120000 }, async () => {
  const { page, errors } = await openPage();
  const run = () =>
    page.evaluate(() => {
      const h = Racer.harness;
      h.resetEvolution(1234);
      return h.runGenerations(2).map((r) => ({
        generation: r.generation,
        bestFitness: r.bestFitness,
        meanFitness: r.meanFitness,
        time: r.time,
        laps: r.laps
      }));
    });

  const first = await run();
  const second = await run();

  assert.equal(first.length, 2);
  assert.equal(first[0].generation, 0);
  assert.equal(first[1].generation, 1);
  for (const row of first) {
    assert.ok(Number.isFinite(row.bestFitness) && row.bestFitness >= 0);
    assert.ok(Number.isFinite(row.meanFitness) && row.meanFitness >= 0);
  }
  assert.deepEqual(first, second);
  assert.deepEqual(errors, []);
  await page.close();
});

test('live episode exposes sensor and progress data and renders motion', async () => {
  const { page, errors } = await openPage();
  const before = await canvasStats(page);
  const data = await page.evaluate(() => {
    const h = Racer.harness;
    h.resetEvolution(777);
    h.startGeneration();
    h.tick(240);
    h.render();
    const snap = h.snapshot();
    return {
      gen: snap.generation,
      alive: snap.alive,
      bestFitness: snap.bestFitness,
      bestLaps: snap.bestLaps,
      carCount: snap.cars.length,
      renderStats: Racer.renderer.stats,
      cars: snap.cars.slice(0, 12).map((c) => ({
        x: c.x,
        y: c.y,
        speed: c.speed,
        maxProgress: c.maxProgress,
        sensors: c.sensors,
        alive: c.alive
      }))
    };
  });
  const after = await canvasStats(page);

  assert.equal(data.carCount, 100);
  assert.ok(data.alive > 0);
  assert.ok(data.bestFitness > 50);
  assert.ok(data.renderStats.carsDrawn > 0);
  assert.equal(after.width, 1280 * (await page.evaluate(() => window.devicePixelRatio || 1)));
  assert.ok(after.colors > 25);
  assert.notEqual(before.checksum, after.checksum, 'canvas should change after stepping');

  for (const car of data.cars) {
    assert.ok(Number.isFinite(car.x) && Number.isFinite(car.y));
    assert.ok(Number.isFinite(car.speed) && car.speed >= 0);
    assert.ok(Number.isFinite(car.maxProgress) && car.maxProgress >= 0);
    assert.equal(car.sensors.length, 7);
    for (const sensor of car.sensors) {
      assert.ok(sensor > 0 && sensor <= RACER_SENSOR_RANGE, `sensor ${sensor}`);
    }
  }

  await page.screenshot({ path: path.join(ARTIFACTS, 'e2e-episode.png') });
  assert.deepEqual(errors, []);
  await page.close();
});


test('training improves the best distance', { timeout: 180000 }, async () => {
  const { page, errors } = await openPage();
  const training = await page.evaluate(() => {
    const h = Racer.harness;
    h.resetEvolution(20261207);
    const runs = h.runGenerations(8);
    const stats = h.getStats();
    return {
      runs: runs.map((r) => ({ generation: r.generation, bestFitness: r.bestFitness })),
      history: stats.history.length,
      genomeLength: stats.bestEverGenome.length,
      first: runs[0].bestFitness,
      last: runs[runs.length - 1].bestFitness
    };
  });

  assert.equal(training.history, 8);
  assert.ok(training.genomeLength > 0);
  assert.ok(training.last >= training.first, `last ${training.last} < first ${training.first}`);

  const pixels = await canvasStats(page);
  assert.ok(pixels.colors > 25);
  await page.screenshot({ path: path.join(ARTIFACTS, 'e2e-best.png') });
  assert.deepEqual(errors, []);
  await page.close();
});

test('leader brain panel renders live activations', { timeout: 120000 }, async () => {
  const { page, errors } = await openPage('?mode=headless&brain=1');
  const first = await page.evaluate(() => {
    const h = Racer.harness;
    h.resetEvolution(4321);
    h.startGeneration();
    h.tick(240);
    Racer.refreshView();
    const brain = h.getLeaderBrain();
    const brainCanvas = document.getElementById('brainCanvas');
    window.__brainPrev = brainCanvas.getContext('2d').getImageData(0, 0, brainCanvas.width, brainCanvas.height).data;
    return {
      panel: getComputedStyle(document.getElementById('brainPanel')).display,
      meta: document.getElementById('brainMeta').textContent,
      car: document.getElementById('brainCar').textContent,
      brain: {
        index: brain.index,
        step: brain.step,
        decisionStep: brain.decisionStep,
        sizes: brain.sizes,
        layers: brain.layers.map((layer) => layer.values.length),
        inputs: brain.inputs,
        hidden: brain.layers[1].values,
        rawOutputs: brain.rawOutputs,
        actions: brain.actions
      },
      view: Racer.brainView.stats
    };
  });

  assert.equal(first.panel, 'block');
  assert.match(first.car, /car \d+/);
  assert.match(first.meta, /G1/);
  assert.deepEqual(Array.from(first.brain.sizes), [12, 16, 12, 3]);
  assert.deepEqual(first.brain.layers, [12, 16, 12, 3]);
  assert.equal(first.brain.inputs.length, 12);
  assert.equal(first.brain.hidden.length, 16);
  assert.equal(first.brain.rawOutputs.length, 3);
  assert.ok(first.brain.actions.steer >= -1 && first.brain.actions.steer <= 1);
  assert.ok(first.brain.actions.throttle >= 0 && first.brain.actions.throttle <= 1);
  assert.ok(first.brain.actions.brake >= 0 && first.brain.actions.brake <= 1);
  for (const value of first.brain.inputs) assert.ok(Number.isFinite(value));
  for (const value of first.brain.hidden) assert.ok(Number.isFinite(value));
  assert.equal(first.view.nodes, 43);
  assert.equal(first.view.edges, 420);

  const initialMode = await page.evaluate(() => ({
    auto: Racer.brainView.auto,
    label: document.getElementById('btnBrainAuto').textContent,
    legend: document.getElementById('brainLegendRight').textContent
  }));
  assert.equal(initialMode.auto, false);
  assert.equal(initialMode.label, 'FIXED');
  assert.match(initialMode.legend, /static/);

  const pixels = await brainCanvasStats(page);
  assert.ok(pixels.colors > 20, `brain colors ${pixels.colors}`);
  assert.ok(pixels.alphaSamples > 100, `brain alpha samples ${pixels.alphaSamples}`);
  assert.ok(pixels.alphaFraction > 0.02);
  await page.locator('#brainPanel').screenshot({ path: path.join(ARTIFACTS, 'e2e-brain-panel.png') });

  await page.click('#btnBrainAuto');
  const autoNow = await page.evaluate(() => ({
    auto: Racer.brainView.auto,
    label: document.getElementById('btnBrainAuto').textContent,
    legend: document.getElementById('brainLegendRight').textContent
  }));
  assert.equal(autoNow.auto, true);
  assert.equal(autoNow.label, 'AUTO');
  assert.match(autoNow.legend, /live signal/);
  await page.evaluate(() => {
    const canvas = document.getElementById('brainCanvas');
    window.__brainPrev = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  });

  const second = await page.evaluate(() => {
    Racer.harness.tick(60);
    Racer.refreshView();
    const brain = Racer.harness.getLeaderBrain();
    const canvas = document.getElementById('brainCanvas');
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    const prev = window.__brainPrev;
    let changed = 0;
    let total = 0;
    for (let i = 0; i < data.length; i += 4 * 17) {
      total++;
      if (
        Math.abs(data[i] - prev[i]) +
        Math.abs(data[i + 1] - prev[i + 1]) +
        Math.abs(data[i + 2] - prev[i + 2]) +
        Math.abs(data[i + 3] - prev[i + 3]) >
        18
      ) {
        changed++;
      }
    }
    window.__brainPrev = data;
    return {
      step: brain.step,
      hidden: brain.layers[1].values,
      meta: document.getElementById('brainMeta').textContent,
      pixelDiff: changed / total
    };
  });
  const pixels2 = await brainCanvasStats(page);
  assert.ok(second.step > first.brain.step);
  assert.notDeepEqual(second.hidden, first.brain.hidden);
  assert.notEqual(second.meta, first.meta);
  assert.notEqual(pixels2.checksum, pixels.checksum);
  assert.ok(second.pixelDiff > 0.02, `brain pixel diff ${second.pixelDiff}`);

  const autoOn = await page.evaluate(() => ({
    auto: Racer.brainView.auto,
    label: document.getElementById('btnBrainAuto').textContent,
    legend: document.getElementById('brainLegendRight').textContent
  }));
  assert.equal(autoOn.auto, true);
  assert.equal(autoOn.label, 'AUTO');
  assert.match(autoOn.legend, /live signal/);
  const autoPixels = await brainCanvasStats(page);

  await page.click('#btnBrainAuto');
  const autoOff = await page.evaluate(() => ({
    auto: Racer.brainView.auto,
    label: document.getElementById('btnBrainAuto').textContent,
    legend: document.getElementById('brainLegendRight').textContent
  }));
  const fixedPixels = await brainCanvasStats(page);
  assert.equal(autoOff.auto, false);
  assert.equal(autoOff.label, 'FIXED');
  assert.match(autoOff.legend, /static/);
  assert.notEqual(fixedPixels.checksum, autoPixels.checksum);
  await page.locator('#brainPanel').screenshot({ path: path.join(ARTIFACTS, 'e2e-brain-fixed.png') });

  await page.click('#btnBrainAuto');
  const autoBack = await page.evaluate(() => ({
    auto: Racer.brainView.auto,
    label: document.getElementById('btnBrainAuto').textContent
  }));
  assert.equal(autoBack.auto, true);
  assert.equal(autoBack.label, 'AUTO');

  await page.screenshot({ path: path.join(ARTIFACTS, 'e2e-brain.png') });
  assert.deepEqual(errors, []);
  await page.close();
});

test('brain panel toggles in windowed mode', async () => {
  const { page, errors } = await openPage('?ui=1');
  await page.waitForTimeout(400);
  const initial = await page.evaluate(() => ({
    display: getComputedStyle(document.getElementById('brainPanel')).display,
    map: getComputedStyle(document.getElementById('mapPanel')).display,
    active: document.getElementById('btnBrain').classList.contains('active')
  }));
  assert.equal(initial.display, 'none');
  assert.equal(initial.map, 'block');
  assert.equal(initial.active, false);

  await page.keyboard.press('n');
  const opened = await page.evaluate(() => ({
    display: getComputedStyle(document.getElementById('brainPanel')).display,
    active: document.getElementById('btnBrain').classList.contains('active')
  }));
  assert.equal(opened.display, 'block');
  assert.equal(opened.active, true);

  await page.keyboard.press('m');
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('mapPanel')).display), 'none');
  await page.keyboard.press('m');
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('mapPanel')).display), 'block');

  await page.click('#btnBrain');
  const closed = await page.evaluate(() => getComputedStyle(document.getElementById('brainPanel')).display);
  assert.equal(closed, 'none');

  await page.keyboard.press('n');
  const reopened = await page.evaluate(() => getComputedStyle(document.getElementById('brainPanel')).display);
  assert.equal(reopened, 'block');

  await page.keyboard.press('a');
  const autoOn = await page.evaluate(() => ({
    auto: Racer.brainView.auto,
    label: document.getElementById('btnBrainAuto').textContent
  }));
  assert.equal(autoOn.auto, true);
  assert.equal(autoOn.label, 'AUTO');
  await page.keyboard.press('a');
  const autoOff = await page.evaluate(() => Racer.brainView.auto);
  assert.equal(autoOff, false);
  assert.deepEqual(errors, []);
  await page.close();
});

test('controls avoid the track panel and only wrap when needed', async () => {
  const { page, errors } = await openPage('?mode=headless&ui=1&brain=0');
  await page.waitForTimeout(300);

  const measure = () =>
    page.evaluate(() => {
      const rect = (id) => {
        const r = document.getElementById(id).getBoundingClientRect();
        return { left: r.left, right: r.right, height: r.height };
      };
      const controls = rect('controls');
      const map = rect('mapPanel');
      return {
        controls,
        map,
        mapDisplay: getComputedStyle(document.getElementById('mapPanel')).display,
        viewportWidth: window.innerWidth,
        centerX: (controls.left + controls.right) / 2
      };
    });

  const wide = await measure();
  assert.equal(wide.mapDisplay, 'block');
  assert.ok(wide.controls.left >= wide.map.right, `wide overlap ${wide.controls.left} < ${wide.map.right}`);
  assert.ok(wide.controls.height <= 60, `wide controls wrapped: ${wide.controls.height}`);

  await page.setViewportSize({ width: 900, height: 800 });
  await page.waitForTimeout(250);
  const narrow = await measure();
  assert.ok(narrow.controls.left >= narrow.map.right, `narrow overlap ${narrow.controls.left} < ${narrow.map.right}`);
  assert.ok(narrow.controls.height > 60, `narrow controls should wrap: ${narrow.controls.height}`);

  await page.keyboard.press('m');
  await page.waitForTimeout(250);
  const noMap = await measure();
  assert.equal(noMap.mapDisplay, 'none');
  assert.ok(noMap.controls.height <= 60, `controls should be one line: ${noMap.controls.height}`);
  assert.ok(Math.abs(noMap.centerX - noMap.viewportWidth / 2) < 6, `controls not centered: ${noMap.centerX}`);

  assert.deepEqual(errors, []);
  await page.close();
});

test('large track follows the leading car with fit/follow camera', { timeout: 120000 }, async () => {
  const { page, errors } = await openPage('?mode=headless&ui=1&brain=0&track=grand-loop');
  const first = await page.evaluate(() => {
    const h = Racer.harness;
    h.setCameraFollow(1);
    h.startGeneration();
    h.tick(300);
    Racer.refreshView();
    const camera = Racer.renderer.stats.camera;
    const leader = h.state.cars[h.state.leaderIndex];
    const info = h.getTrackInfo();
    return {
      id: info.id,
      bounds: info.bounds,
      cameraMode: h.state.cameraMode,
      camera,
      leader: { x: leader.x, y: leader.y },
      leaderIndex: h.state.leaderIndex,
      map: Racer.minimap.stats,
      mapDisplay: getComputedStyle(document.getElementById('mapPanel')).display,
      brainDisplay: getComputedStyle(document.getElementById('brainPanel')).display,
      options: Array.from(document.querySelectorAll('#selTrack option')).map((option) => option.value),
      selected: document.getElementById('selTrack').value,
      trackName: info.name,
      cameraLabel: document.getElementById('btnCamera').textContent
    };
  });

  assert.equal(first.id, 'grand-loop');
  assert.equal(first.cameraMode, 'follow');
  assert.equal(first.camera.mode, 'follow');
  assert.equal(first.cameraLabel, 'Follow');
  assert.ok(first.camera.visibleW < first.bounds.maxX - first.bounds.minX);
  assert.ok(first.camera.visibleH < first.bounds.maxY - first.bounds.minY);
  const offset = Math.hypot(
    first.camera.centerX - first.leader.x,
    first.camera.centerY - first.leader.y
  );
  assert.ok(offset < 260, `camera offset ${offset}`);
  assert.equal(first.mapDisplay, 'block');
  assert.equal(first.brainDisplay, 'none');
  assert.deepEqual(first.options, [
    'circuit',
    'grand-loop',
    'narrows',
    'bale-run',
    'twisted-snake',
    'kaleidoscope',
    'hairball',
    'maelstrom',
    'mountain-pass'
  ]);
  assert.equal(first.selected, 'grand-loop');
  assert.equal(first.trackName, 'Grand Loop');
  assert.equal(first.map.leader, first.leaderIndex);
  assert.ok(first.map.cars > 0);

  const mapPixels = await minimapStats(page);
  assert.ok(mapPixels.colors > 8, `minimap colors ${mapPixels.colors}`);
  assert.ok(mapPixels.alphaSamples > 100);
  await page.screenshot({ path: path.join(ARTIFACTS, 'e2e-grand-follow.png') });

  const moved = await page.evaluate(() => {
    const before = { x: Racer.renderer.stats.camera.centerX, y: Racer.renderer.stats.camera.centerY };
    Racer.harness.tick(240);
    Racer.refreshView();
    const h = Racer.harness;
    const camera = Racer.renderer.stats.camera;
    const leader = h.state.cars[h.state.leaderIndex];
    const bounds = Racer.viewGeometry.visualBounds(h.track, h.config.render.trackEdgeWidth);
    return {
      before,
      after: { x: camera.centerX, y: camera.centerY },
      leader: { x: leader.x, y: leader.y },
      screen: Racer.renderer.project(leader.x, leader.y),
      limits: Racer.viewGeometry.centerLimits(
        bounds,
        camera.scale,
        camera.viewW - camera.padding * 2,
        camera.viewH - camera.padding * 2,
        camera.rotation
      )
    };
  });
  assert.ok(
    Math.hypot(moved.after.x - moved.before.x, moved.after.y - moved.before.y) > 50,
    'camera should move with the leader'
  );
  assert.ok(moved.after.x >= moved.limits.x.min - 1 && moved.after.x <= moved.limits.x.max + 1);
  assert.ok(moved.after.y >= moved.limits.y.min - 1 && moved.after.y <= moved.limits.y.max + 1);
  assert.ok(moved.screen.x >= 0 && moved.screen.x <= 1280);
  assert.ok(moved.screen.y >= 0 && moved.screen.y <= 800);

  await page.keyboard.press('c');
  const zoomed2 = await page.evaluate(() => ({
    zoom: Racer.harness.state.cameraZoom,
    label: document.getElementById('btnCamera').textContent
  }));
  assert.equal(zoomed2.zoom, 2);
  assert.equal(zoomed2.label, 'Follow 2\u00d7');
  await page.keyboard.press('c');
  const zoomed3 = await page.evaluate(() => Racer.harness.state.cameraZoom);
  assert.equal(zoomed3, 3);
  await page.keyboard.press('c');
  const fit = await page.evaluate(() => {
    const h = Racer.harness;
    const start = Racer.renderer.stats.camera;
    h.render({ dtSim: 1 / 60, dtReal: 1 / 60 });
    const oneFrame = Racer.renderer.stats.camera;
    for (let i = 0; i < 120; i++) h.render({ dtSim: 1 / 60, dtReal: 1 / 60 });
    const end = Racer.renderer.stats.camera;
    return {
      mode: h.state.cameraMode,
      label: document.getElementById('btnCamera').textContent,
      start,
      oneFrame,
      end,
      bounds: h.getTrackInfo().bounds
    };
  });
  assert.equal(fit.mode, 'fit');
  assert.equal(fit.label, 'Fit');
  assert.equal(fit.start.panning, true);
  assert.equal(fit.oneFrame.mode, 'fit');
  assert.ok(fit.oneFrame.scale < fit.start.scale, `zoom should start easing: start= one= end=`);
  assert.ok(fit.oneFrame.scale > fit.end.scale, 'first frame should not snap');
  assert.equal(fit.end.panning, false);
  assert.ok(fit.end.visibleW >= fit.bounds.maxX - fit.bounds.minX);
  assert.ok(fit.end.visibleH >= fit.bounds.maxY - fit.bounds.minY);
  await page.screenshot({ path: path.join(ARTIFACTS, 'e2e-grand-fit.png') });

  const snappedBack = await page.evaluate(() => {
    const h = Racer.harness;
    h.setCameraMode('follow');
    Racer.refreshView();
    const camera = Racer.renderer.stats.camera;
    const leader = h.state.cars[h.state.leaderIndex];
    return {
      mode: h.state.cameraMode,
      panning: camera.panning,
      screen: Racer.renderer.project(leader.x, leader.y)
    };
  });
  assert.equal(snappedBack.mode, 'follow');
  assert.equal(snappedBack.panning, false);
  assert.ok(snappedBack.screen.x >= 0 && snappedBack.screen.x <= 1280);
  assert.ok(snappedBack.screen.y >= 0 && snappedBack.screen.y <= 800);

  assert.deepEqual(errors, []);
  await page.close();
});

test('camera view cycles follow zoom levels and map tap toggles fit and follow', { timeout: 120000 }, async () => {
  const { page, errors } = await openPage('?mode=headless&ui=1&brain=0&track=grand-loop');
  const initial = await page.evaluate(() => {
    const h = Racer.harness;
    h.startGeneration();
    h.tick(120);
    Racer.refreshView();
    const c1 = (h.setCameraZoom(1), h.render({ snapCamera: true }), Racer.renderer.stats.camera.scale);
    const c2 = (h.setCameraZoom(2), h.render({ snapCamera: true }), Racer.renderer.stats.camera.scale);
    h.setCameraZoom(1);
    Racer.refreshView();
    return {
      mode: h.state.cameraMode,
      zoom: h.state.cameraZoom,
      label: document.getElementById('btnCamera').textContent,
      scale1: c1,
      scale2: c2
    };
  });
  assert.equal(initial.mode, 'follow');
  assert.equal(initial.zoom, 1);
  assert.equal(initial.label, 'Follow');
  assert.ok(initial.scale2 > initial.scale1 * 1.9, `zoom scale ${initial.scale1} -> ${initial.scale2}`);

  await page.click('#btnCamera');
  let state = await page.evaluate(() => ({
    mode: Racer.harness.state.cameraMode,
    zoom: Racer.harness.state.cameraZoom,
    label: document.getElementById('btnCamera').textContent
  }));
  assert.equal(state.mode, 'follow');
  assert.equal(state.zoom, 2);
  assert.equal(state.label, 'Follow 2\u00d7');
  await page.evaluate(() => Racer.refreshView());
  state = await page.evaluate(() => ({
    zoom: Racer.harness.state.cameraZoom,
    label: document.getElementById('btnCamera').textContent
  }));
  assert.equal(state.zoom, 2);
  assert.equal(state.label, 'Follow 2\u00d7');

  await page.click('#btnCamera');
  state = await page.evaluate(() => ({
    zoom: Racer.harness.state.cameraZoom,
    label: document.getElementById('btnCamera').textContent
  }));
  assert.equal(state.zoom, 3);
  assert.equal(state.label, 'Follow 3\u00d7');

  await page.click('#btnCamera');
  state = await page.evaluate(() => ({
    mode: Racer.harness.state.cameraMode,
    zoom: Racer.harness.state.cameraZoom,
    label: document.getElementById('btnCamera').textContent
  }));
  assert.equal(state.mode, 'fit');
  assert.equal(state.label, 'Fit');
  assert.equal(state.zoom, 3);

  await page.click('#mapPanel');
  state = await page.evaluate(() => ({
    mode: Racer.harness.state.cameraMode,
    zoom: Racer.harness.state.cameraZoom,
    label: document.getElementById('btnCamera').textContent
  }));
  assert.equal(state.mode, 'follow');
  assert.equal(state.zoom, 3);
  assert.equal(state.label, 'Follow 3\u00d7');

  await page.click('#mapPanel');
  state = await page.evaluate(() => ({
    mode: Racer.harness.state.cameraMode,
    label: document.getElementById('btnCamera').textContent
  }));
  assert.equal(state.mode, 'fit');
  assert.equal(state.label, 'Fit');

  await page.click('#btnCamera');
  state = await page.evaluate(() => ({
    mode: Racer.harness.state.cameraMode,
    zoom: Racer.harness.state.cameraZoom,
    label: document.getElementById('btnCamera').textContent
  }));
  assert.equal(state.mode, 'follow');
  assert.equal(state.zoom, 1);
  assert.equal(state.label, 'Follow');

  await page.dispatchEvent('#stage', 'wheel', { deltaY: -300, deltaMode: 0 });
  const wheeled = await page.evaluate(() => ({
    zoom: Racer.harness.state.cameraZoom,
    label: document.getElementById('btnCamera').textContent
  }));
  assert.ok(wheeled.zoom > 1, `wheel should zoom in, zoom=${wheeled.zoom}`);
  assert.ok(wheeled.zoom < 4);
  assert.notEqual(wheeled.label, 'Follow');

  const clamped = await page.evaluate(() => {
    const h = Racer.harness;
    h.setCameraZoom(99);
    const high = h.state.cameraZoom;
    h.setCameraZoom(0.1);
    const low = h.state.cameraZoom;
    h.setCameraZoom(2);
    h.resetEvolution(7);
    const afterReset = h.state.cameraZoom;
    h.setCameraZoom(3);
    h.startManual();
    const afterManual = h.state.cameraZoom;
    return { high, low, afterReset, afterManual };
  });
  assert.equal(clamped.high, 4);
  assert.equal(clamped.low, 1);
  assert.equal(clamped.afterReset, 1);
  assert.equal(clamped.afterManual, 1);

  const zoomFollow = await page.evaluate(() => {
    const h = Racer.harness;
    h.startDemo();
    h.setCameraFollow(1);
    h.setCameraMode('follow');
    h.setCameraZoom(4);
    h.render({ snapCamera: true, dtSim: 1 / 60, dtReal: 1 / 60 });
    let offscreen = 0;
    let maxLag = 0;
    for (let i = 0; i < 300; i++) {
      h.tick(1);
      h.render({ dtSim: 1 / 60, dtReal: 1 / 60 });
      const car = h.state.cars[0];
      if (!car) continue;
      const screen = Racer.renderer.project(car.x, car.y);
      if (screen.x < 0 || screen.x > 1280 || screen.y < 0 || screen.y > 800) offscreen++;
      maxLag = Math.max(
        maxLag,
        Math.hypot(Racer.renderer.stats.camera.centerX - car.x, Racer.renderer.stats.camera.centerY - car.y)
      );
    }
    return { offscreen, maxLag, alive: h.state.cars[0] && h.state.cars[0].alive };
  });
  assert.equal(zoomFollow.offscreen, 0, 'max zoom camera should keep the car on screen');
  assert.ok(zoomFollow.maxLag < 90, `max zoom camera lag ${zoomFollow.maxLag}`);

  assert.deepEqual(errors, []);
  await page.close();
});

test('skid marks batch into a handful of strokes on the first corner', { timeout: 120000 }, async () => {
  const { page, errors } = await openPage('?mode=headless&ui=1&brain=0&track=mountain-pass');
  const result = await page.evaluate(() => {
    const h = Racer.harness;
    const canvas = document.getElementById('stage');
    const ctx = canvas.getContext('2d');
    const origStroke = ctx.stroke.bind(ctx);
    const isSkid = () => /^rgba\(6, 8, 11/.test(String(ctx.strokeStyle));
    let skidStrokes = 0;
    let totalStrokes = 0;
    ctx.stroke = (...args) => {
      totalStrokes++;
      if (isSkid()) skidStrokes++;
      return origStroke(...args);
    };
    h.startGeneration();
    let maxSegments = 0;
    let maxSkidStrokes = 0;
    let maxTotalStrokes = 0;
    for (let f = 0; f < 130; f++) {
      h.tick(1);
      skidStrokes = 0;
      totalStrokes = 0;
      h.render({ dtSim: 1 / 60, dtReal: 1 / 60 });
      const segments = Racer.renderer.stats.skidSegments;
      maxSegments = Math.max(maxSegments, segments);
      maxSkidStrokes = Math.max(maxSkidStrokes, skidStrokes);
      maxTotalStrokes = Math.max(maxTotalStrokes, totalStrokes);
    }
    return { maxSegments, maxSkidStrokes, maxTotalStrokes };
  });
  assert.ok(result.maxSegments > 300, `expected skid marks, got ${result.maxSegments}`);
  assert.ok(result.maxSkidStrokes <= 30, `skid strokes/frame ${result.maxSkidStrokes}`);
  assert.ok(result.maxSkidStrokes < result.maxTotalStrokes / 2);
  assert.deepEqual(errors, []);
  await page.close();
});

test('track selector switches layouts and resets the run', { timeout: 120000 }, async () => {
  const { page, errors } = await openPage('?mode=headless&ui=1&brain=0');

  await page.selectOption('#selTrack', 'narrows');
  await page.waitForFunction(() => Racer.harness.track.id === 'narrows');
  const narrows = await page.evaluate(() => {
    const h = Racer.harness;
    const info = h.getTrackInfo();
    return {
      id: info.id,
      generation: h.state.gen,
      cameraMode: h.state.cameraMode,
      minWidth: info.minWidth,
      bales: info.baleCount,
      mapName: info.name,
      selected: document.getElementById('selTrack').value,
      cameraLabel: document.getElementById('btnCamera').textContent,
      warnings: Racer.harness.track.warnings.length
    };
  });
  assert.equal(narrows.id, 'narrows');
  assert.equal(narrows.generation, 0);
  assert.equal(narrows.cameraMode, 'follow');
  assert.ok(narrows.minWidth < 50);
  assert.equal(narrows.bales, 2);
  assert.equal(narrows.mapName, 'Narrows');
  assert.equal(narrows.selected, 'narrows');
  assert.equal(narrows.cameraLabel, 'Follow');
  assert.equal(narrows.warnings, 0);

  await page.keyboard.press('c');
  await page.keyboard.press('c');
  await page.keyboard.press('c');
  await page.evaluate(() => Racer.refreshView());
  await page.screenshot({ path: path.join(ARTIFACTS, 'e2e-narrows-fit.png') });

  await page.selectOption('#selTrack', 'bale-run');
  await page.waitForFunction(() => Racer.harness.track.id === 'bale-run');
  const baleRun = await page.evaluate(() => {
    const h = Racer.harness;
    const info = h.getTrackInfo();
    return {
      id: info.id,
      bales: info.baleCount,
      cameraMode: h.state.cameraMode,
      mapName: info.name
    };
  });
  assert.equal(baleRun.id, 'bale-run');
  assert.ok(baleRun.bales >= 20);
  assert.equal(baleRun.cameraMode, 'follow');
  assert.equal(baleRun.mapName, 'Bale Run');

  await page.selectOption('#selTrack', 'circuit');
  await page.waitForFunction(() => Racer.harness.track.id === 'circuit');
  const circuit = await page.evaluate(() => ({
    cameraMode: Racer.harness.state.cameraMode,
    cameraLabel: document.getElementById('btnCamera').textContent,
    bales: Racer.harness.track.baleCount
  }));
  assert.equal(circuit.cameraMode, 'fit');
  assert.equal(circuit.cameraLabel, 'Fit');
  assert.equal(circuit.bales, 0);

  assert.deepEqual(errors, []);
  await page.close();
});

test('rectangular bales render on the track', { timeout: 120000 }, async () => {
  const { page, errors } = await openPage('?mode=headless&ui=1&brain=0&track=bale-run&camera=fit');
  const sample = await page.evaluate(() => {
    const h = Racer.harness;
    h.startGeneration();
    h.tick(120);
    Racer.refreshView();
    const camera = Racer.renderer.camera;
    const bale = h.track.bales[0];
    const canvas = document.getElementById('stage');
    const dpr = canvas.width / canvas.clientWidth;
    const ctx = canvas.getContext('2d');
    const sx = Math.round((bale.x * camera.scale + camera.ox) * dpr);
    const sy = Math.round((bale.y * camera.scale + camera.oy) * dpr);
    let best = null;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const pixel = ctx.getImageData(sx + dx, sy + dy, 1, 1).data;
        const score = pixel[0] - pixel[2];
        if (!best || score > best.score) {
          best = { pixel: Array.from(pixel), score };
        }
      }
    }
    return {
      bale: { x: bale.x, y: bale.y, length: bale.length, width: bale.width },
      pixel: best.pixel,
      screen: { x: sx, y: sy }
    };
  });

  assert.ok(sample.pixel[0] > 100, `bale red ${sample.pixel[0]}`);
  assert.ok(sample.pixel[0] > sample.pixel[2] + 40, `bale colors ${sample.pixel}`);
  await page.screenshot({ path: path.join(ARTIFACTS, 'e2e-bale-run-fit.png') });
  assert.deepEqual(errors, []);
  await page.close();
});

test('camera pans when the leader changes', { timeout: 120000 }, async () => {
  const { page, errors } = await openPage('?mode=headless&ui=1&brain=0&track=grand-loop');
  const result = await page.evaluate(() => {
    const h = Racer.harness;
    h.setCameraFollow(1);
    h.startGeneration();
    h.tick(300);
    Racer.refreshView();

    const oldIndex = h.state.leaderIndex;
    const oldCar = h.state.cars[oldIndex];
    let farIndex = -1;
    let farDistance = -1;
    for (let i = 0; i < h.state.cars.length; i++) {
      const car = h.state.cars[i];
      if (!car.alive || i === oldIndex) continue;
      const distance = Math.hypot(car.x - oldCar.x, car.y - oldCar.y);
      if (distance > farDistance) {
        farDistance = distance;
        farIndex = i;
      }
    }
    h.state.cars[farIndex].maxProgress = oldCar.maxProgress + 1000;
    oldCar.alive = false;
    h.tick(1);

    const newIndex = h.state.leaderIndex;
    const before = Racer.renderer.stats.camera;
    h.render({ dtSim: 1 / 60, dtReal: 1 / 60 });
    const firstFrame = Racer.renderer.stats.camera;
    for (let i = 0; i < 120; i++) h.render({ dtSim: 1 / 60, dtReal: 1 / 60 });
    const end = Racer.renderer.stats.camera;

    return {
      oldIndex,
      newIndex,
      leaderChangeDistance: farDistance,
      before,
      firstFrame,
      end
    };
  });

  assert.notEqual(result.newIndex, result.oldIndex);
  assert.ok(result.leaderChangeDistance > 100, `leader distance ${result.leaderChangeDistance}`);
  assert.equal(result.before.panning, false);
  assert.equal(result.firstFrame.panning, true);
  assert.ok(
    Math.hypot(
      result.firstFrame.centerX - result.before.centerX,
      result.firstFrame.centerY - result.before.centerY
    ) > 0.5
  );
  assert.ok(
    Math.hypot(
      result.firstFrame.centerX - result.end.targetCenterX,
      result.firstFrame.centerY - result.end.targetCenterY
    ) > 2,
    'first frame should not snap to the new leader'
  );
  assert.equal(result.end.panning, false);
  assert.ok(
    Math.hypot(
      result.end.centerX - result.end.targetCenterX,
      result.end.centerY - result.end.targetCenterY
    ) < 2
  );

  assert.deepEqual(errors, []);
  await page.close();
});
test('camera follow smoothing changes panning and the old slider is gone', { timeout: 120000 }, async () => {
  const { page, errors } = await openPage('?mode=headless&ui=1&brain=0&track=grand-loop');

  const result = await page.evaluate(() => {
    const h = Racer.harness;

    function firstFrameMove(follow) {
      h.setCameraFollow(follow);
      h.resetEvolution(1234);
      h.startGeneration();
      h.tick(1);
      Racer.refreshView();
      const before = Racer.renderer.stats.camera;
      const leader = h.state.cars[h.state.leaderIndex];
      const bounds = h.getTrackInfo().bounds;
      leader.x = (bounds.minX + bounds.maxX) / 2;
      leader.y = (bounds.minY + bounds.maxY) / 2;
      h.render({ dtSim: 1 / 60, dtReal: 1 / 60 });
      const after = Racer.renderer.stats.camera;
      return Math.hypot(after.centerX - before.centerX, after.centerY - before.centerY);
    }

    const slowMove = firstFrameMove(0);
    const fastMove = firstFrameMove(1);
    return { slowMove, fastMove, hasSlider: !!document.getElementById('camSpeed') };
  });

  assert.equal(result.hasSlider, false);
  assert.ok(result.slowMove > 0, `slow move ${result.slowMove}`);
  assert.ok(
    result.slowMove < result.fastMove * 0.5,
    `slow=${result.slowMove} fast=${result.fastMove}`
  );

  assert.deepEqual(errors, []);
  await page.close();
});

test('new generation glides the camera back to the start with acceleration and deceleration', { timeout: 120000 }, async () => {
  const { page, errors } = await openPage('?mode=headless&ui=1&brain=0&track=grand-loop');

  const result = await page.evaluate(() => {
    const h = Racer.harness;
    h.setCameraFollow(1);
    h.resetEvolution(4242);
    h.startGeneration();
    h.tick(300);
    Racer.refreshView();
    const before = Racer.renderer.stats.camera;

    h.startGeneration();
    const centers = [];
    for (let i = 0; i < 96; i++) {
      h.render({ dtSim: 1 / 60, dtReal: 1 / 60 });
      const camera = Racer.renderer.stats.camera;
      centers.push({
        x: camera.centerX,
        y: camera.centerY,
        targetX: camera.targetCenterX,
        targetY: camera.targetCenterY
      });
    }

    const speeds = [];
    for (let i = 1; i < centers.length; i++) {
      speeds.push(
        Math.hypot(centers[i].x - centers[i - 1].x, centers[i].y - centers[i - 1].y)
      );
    }
    const peak = Math.max(...speeds);
    const peakIndex = speeds.indexOf(peak);
    const last = centers[centers.length - 1];
    return {
      peak,
      peakIndex,
      firstAvg: (speeds[0] + speeds[1] + speeds[2]) / 3,
      lastAvg: (speeds[speeds.length - 1] + speeds[speeds.length - 2] + speeds[speeds.length - 3]) / 3,
      finalDistance: Math.hypot(last.x - last.targetX, last.y - last.targetY),
      moved: Math.hypot(last.x - before.centerX, last.y - before.centerY),
      count: speeds.length
    };
  });

  assert.ok(result.moved > 150, `moved ${result.moved}`);
  assert.ok(
    result.peakIndex > 2 && result.peakIndex < result.count - 3,
    `peak at ${result.peakIndex}/${result.count}`
  );
  assert.ok(result.firstAvg < result.peak * 0.7, `first ${result.firstAvg} peak ${result.peak}`);
  assert.ok(result.lastAvg < result.peak * 0.7, `last ${result.lastAvg} peak ${result.peak}`);
  assert.ok(result.finalDistance < 5, `final distance ${result.finalDistance}`);

  assert.deepEqual(errors, []);
  await page.close();
});

test('save and restore restart with the saved population', { timeout: 120000 }, async () => {
  const { page, errors } = await openPage('?mode=headless&ui=1&brain=0&track=grand-loop');

  const saved = await page.evaluate(() => {
    const h = Racer.harness;
    h.resetEvolution(777);
    const payload = h.exportPopulation();
    document.getElementById('btnSave').click();
    const statusEl = document.getElementById('popStatus');
    return {
      first: payload.population[0].slice(0, 6),
      count: payload.population.length,
      stored: !!window.localStorage.getItem('racer.population.v1'),
      status: statusEl.textContent,
      statusClass: statusEl.className,
      statusPosition: getComputedStyle(statusEl).position,
      saveLabel: document.getElementById('btnSave').textContent,
      hasRestore: !!document.getElementById('btnRestore'),
      extras: ['btnPopExport', 'btnPopImport', 'btnPopClear', 'popFile'].filter((id) =>
        document.getElementById(id)
      )
    };
  });
  assert.equal(saved.stored, true);
  assert.ok(saved.status.startsWith('Saved'), saved.status);
  assert.match(saved.statusClass, /\btoast\b/);
  assert.match(saved.statusClass, /\bshow\b/);
  assert.equal(saved.statusPosition, 'absolute');
  assert.equal(saved.saveLabel, 'Save');
  assert.equal(saved.hasRestore, true);
  assert.deepEqual(saved.extras, []);
  await page.waitForFunction(() => document.getElementById('popStatus').textContent === '');

  await page.selectOption('#selTrack', 'narrows');
  await page.waitForFunction(() => Racer.harness.track.id === 'narrows');
  const switched = await page.evaluate(() => ({
    gen: Racer.harness.state.gen,
    first: Racer.harness.getPopulation()[0].slice(0, 6)
  }));
  assert.equal(switched.gen, 0);
  assert.notDeepEqual(switched.first, saved.first);

  await page.evaluate(() => document.getElementById('btnRestore').click());
  const restored = await page.evaluate(() => ({
    track: Racer.harness.track.id,
    gen: Racer.harness.state.gen,
    first: Racer.harness.getPopulation()[0].slice(0, 6),
    status: document.getElementById('popStatus').textContent
  }));
  assert.equal(restored.track, 'narrows');
  assert.equal(restored.gen, 0);
  assert.deepEqual(restored.first, saved.first);
  assert.ok(restored.status.startsWith('Restored'), restored.status);

  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.Racer && window.Racer.ready);
  const afterReload = await page.evaluate(() => ({
    first: Racer.harness.getPopulation()[0].slice(0, 6),
    stored: !!window.localStorage.getItem('racer.population.v1'),
    status: document.getElementById('popStatus').textContent
  }));
  assert.equal(afterReload.stored, true);
  assert.notDeepEqual(afterReload.first, saved.first);
  assert.equal(afterReload.status, '');

  await page.evaluate(() => document.getElementById('btnRestore').click());
  const restoredAgain = await page.evaluate(() =>
    Racer.harness.getPopulation()[0].slice(0, 6)
  );
  assert.deepEqual(restoredAgain, saved.first);

  await page.evaluate(() => window.localStorage.removeItem('racer.population.v1'));
  const empty = await page.evaluate(() => {
    document.getElementById('btnRestore').click();
    const el = document.getElementById('popStatus');
    return { text: el.textContent, cls: el.className };
  });
  assert.equal(empty.text, 'No saved population');
  assert.match(empty.cls, /\bis-error\b/);

  assert.deepEqual(errors, []);
  await page.close();
});

test('run duration shows the track default and resets on track switch', { timeout: 120000 }, async () => {
  const { page, errors } = await openPage('?mode=headless&ui=1&brain=0&track=grand-loop');

  const initial = await page.evaluate(() => {
    const select = document.getElementById('selTime');
    const def = Racer.harness.track.maxSeconds;
    const options = Array.from(select.options);
    const defaultOption = options.find((option) => option.value === 'default');
    const times = options
      .filter((option) => option.value !== 'unlimited')
      .map((option) => (option.value === 'default' ? def : Number(option.value)));
    return {
      value: select.value,
      defaultLabel: defaultOption ? defaultOption.textContent : null,
      hasTrackDefault: options.some(
        (option) => option.value === 'default' && /default/i.test(option.textContent)
      ),
      ordered: times.every((time, index) => index === 0 || time >= times[index - 1]),
      camGone: !document.getElementById('camSpeed'),
      def
    };
  });
  assert.equal(initial.value, 'default');
  assert.equal(initial.defaultLabel, `${initial.def}s`);
  assert.equal(initial.hasTrackDefault, false);
  assert.equal(initial.ordered, true);
  assert.equal(initial.camGone, true);

  const timed = await page.evaluate(() => {
    const select = document.getElementById('selTime');
    select.value = '10';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    Racer.harness.startGeneration();
    return {
      maxSteps: Racer.harness.episode.maxSteps,
      timeLimit: Racer.harness.state.timeLimitSeconds,
      lapActive: document.getElementById('lapWrap').classList.contains('active')
    };
  });
  assert.equal(timed.maxSteps, Math.round(10 * 60));
  assert.equal(timed.timeLimit, 10);
  assert.equal(timed.lapActive, false);

  const unlimited = await page.evaluate(() => {
    const select = document.getElementById('selTime');
    select.value = 'unlimited';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    const laps = document.getElementById('lapLimit');
    laps.value = '3';
    laps.dispatchEvent(new Event('change', { bubbles: true }));
    Racer.harness.startGeneration();
    return {
      infinite: !Number.isFinite(Racer.harness.episode.maxSteps),
      lapLimit: Racer.harness.episode.lapLimit,
      lapActive: document.getElementById('lapWrap').classList.contains('active')
    };
  });
  assert.equal(unlimited.infinite, true);
  assert.equal(unlimited.lapLimit, 3);
  assert.equal(unlimited.lapActive, true);

  await page.selectOption('#selTrack', 'narrows');
  await page.waitForFunction(() => Racer.harness.track.id === 'narrows');
  const switched = await page.evaluate(() => {
    const select = document.getElementById('selTime');
    const def = Racer.harness.track.maxSeconds;
    const options = Array.from(select.options);
    const defaultOption = options.find((option) => option.value === 'default');
    const times = options
      .filter((option) => option.value !== 'unlimited')
      .map((option) => (option.value === 'default' ? def : Number(option.value)));
    return {
      value: select.value,
      defaultLabel: defaultOption ? defaultOption.textContent : null,
      def,
      timeLimit: Racer.harness.state.timeLimitSeconds,
      lapActive: document.getElementById('lapWrap').classList.contains('active'),
      ordered: times.every((time, index) => index === 0 || time >= times[index - 1])
    };
  });
  assert.equal(switched.value, 'default');
  assert.equal(switched.defaultLabel, `${switched.def}s`);
  assert.equal(switched.timeLimit, undefined);
  assert.equal(switched.lapActive, false);
  assert.equal(switched.ordered, true);

  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.Racer && window.Racer.ready);
  const reloaded = await page.evaluate(() => {
    const select = document.getElementById('selTime');
    const def = Racer.harness.track.maxSeconds;
    const options = Array.from(select.options);
    const defaultOption = options.find((option) => option.value === 'default');
    const times = options
      .filter((option) => option.value !== 'unlimited')
      .map((option) => (option.value === 'default' ? def : Number(option.value)));
    return {
      value: select.value,
      defaultLabel: defaultOption ? defaultOption.textContent : null,
      def,
      lap: document.getElementById('lapLimit').value,
      ordered: times.every((time, index) => index === 0 || time >= times[index - 1])
    };
  });
  assert.equal(reloaded.value, 'default');
  assert.equal(reloaded.defaultLabel, `${reloaded.def}s`);
  assert.equal(reloaded.lap, '2');
  assert.equal(reloaded.ordered, true);

  assert.deepEqual(errors, []);
  await page.close();
});

test('single-file build loads from file:// with no external assets', { timeout: 120000 }, async () => {
  const fileUrl = pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html')).href + '?mode=headless&brain=1';
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  const failures = [];
  page.on('pageerror', (error) => errors.push(error.stack || error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('requestfailed', (request) => failures.push(request.url()));

  await page.goto(fileUrl, { waitUntil: 'load' });
  await page.waitForFunction(() => window.Racer && window.Racer.ready);

  const info = await page.evaluate(() => ({
    scripts: document.querySelectorAll('script[src]').length,
    stylesheets: document.querySelectorAll('link[rel="stylesheet"]').length,
    inlineScripts: document.querySelectorAll('script:not([src])').length,
    headless: document.body.classList.contains('headless'),
    brainDisplay: getComputedStyle(document.getElementById('brainPanel')).display,
    totalLength: Racer.track.totalLength
  }));
  assert.equal(info.scripts, 0);
  assert.equal(info.stylesheets, 0);
  assert.ok(info.inlineScripts > 0);
  assert.equal(info.headless, true);
  assert.equal(info.brainDisplay, 'block');
  assert.ok(info.totalLength > 1000);

  const best = await page.evaluate(() => {
    const h = Racer.harness;
    h.resetEvolution(9);
    const summary = h.runGeneration();
    h.startGeneration();
    h.tick(180);
    Racer.refreshView();
    return summary.bestFitness;
  });
  assert.ok(Number.isFinite(best) && best >= 0);

  const pixels = await canvasStats(page);
  const brainPixels = await brainCanvasStats(page);
  assert.ok(pixels.colors > 25);
  assert.ok(brainPixels.colors > 20);
  assert.ok(brainPixels.alphaSamples > 100);
  await page.screenshot({ path: path.join(ARTIFACTS, 'e2e-single-file.png') });
  assert.deepEqual(failures, []);
  assert.deepEqual(errors, []);
  await page.close();
});
test('compact layout keeps the stage between header and dock across phone and tablet sizes', async () => {
  const sizes = [
    { name: 'portrait', width: 390, height: 844 },
    { name: 'small-portrait', width: 360, height: 640 },
    { name: 'tiny-portrait', width: 320, height: 568 },
    { name: 'landscape', width: 844, height: 390 },
    { name: 'wide-landscape', width: 932, height: 430 },
    { name: 'small-landscape', width: 568, height: 320 },
    { name: 'tablet', width: 768, height: 1024 },
    { name: 'tablet-landscape', width: 1024, height: 768 }
  ];
  const primaryIds = [
    'selTrack',
    'btnPause',
    'btnSpeed',
    'btnCamera',
    'btnTune',
    'btnMap',
    'btnBrain',
    'btnMore'
  ];

  for (const size of sizes) {
    const { context, page, errors } = await openMobilePage(size);
    await page.waitForTimeout(250);
    const layout = await page.evaluate(
      ({ primaryIds }) => {
        const box = (id) => {
          const node = document.getElementById(id);
          const rect = node.getBoundingClientRect();
          const style = getComputedStyle(node);
          return {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            right: rect.right,
            bottom: rect.bottom,
            display: style.display
          };
        };
        const bounds = Racer.harness.getTrackInfo().bounds;
        return {
          compact: matchMedia('(max-width: 860px), (pointer: coarse) and (max-width: 1366px)').matches,
          viewport: { width: window.innerWidth, height: window.innerHeight },
          scroll: {
            width: document.documentElement.scrollWidth,
            height: document.documentElement.scrollHeight
          },
          bodyClass: document.body.className,
          hud: box('hud'),
          stage: box('stage'),
          controls: box('controls'),
          map: box('mapPanel'),
          brain: box('brainPanel'),
          run: box('runSheet'),
          backdrop: box('sheetBackdrop'),
          primary: primaryIds.map((id) => {
            const node = document.getElementById(id);
            return Object.assign(box(id), { id, fontSize: parseFloat(getComputedStyle(node).fontSize) });
          }),
          render: {
            width: Racer.renderer.stats.width,
            height: Racer.renderer.stats.height,
            visibleW: Racer.renderer.stats.camera.visibleW,
            visibleH: Racer.renderer.stats.camera.visibleH,
            rotation: Racer.renderer.stats.camera.rotation,
            padding: Racer.renderer.stats.camera.padding,
            framing: Racer.renderer.stats.framing,
            boundsW: bounds.maxX - bounds.minX,
            boundsH: bounds.maxY - bounds.minY
          }
        };
      },
      { primaryIds }
    );

    assert.equal(layout.compact, true, `${size.name}: compact layout should be active`);
    assert.equal(layout.bodyClass.includes('sheet-open'), false, `${size.name}: no sheet by default`);
    assert.equal(layout.map.display, 'none', `${size.name}: map starts closed`);
    assert.equal(layout.brain.display, 'none', `${size.name}: network starts closed`);
    assert.equal(layout.run.display, 'none', `${size.name}: run sheet starts closed`);
    assert.ok(layout.scroll.width <= layout.viewport.width, `${size.name}: horizontal overflow`);
    assert.ok(layout.scroll.height <= layout.viewport.height, `${size.name}: vertical overflow`);

    assert.ok(layout.controls.x >= -0.5, `${size.name}: dock off left edge`);
    assert.ok(layout.controls.right <= layout.viewport.width + 0.5, `${size.name}: dock off right edge`);
    assert.ok(layout.controls.bottom <= layout.viewport.height + 0.5, `${size.name}: dock off bottom`);
    assert.ok(
      layout.stage.y >= layout.hud.bottom - 0.5,
      `${size.name}: stage starts under the header (${layout.stage.y} < ${layout.hud.bottom})`
    );
    assert.ok(
      layout.stage.bottom <= layout.controls.y + 0.5,
      `${size.name}: stage ends under the dock (${layout.stage.bottom} > ${layout.controls.y})`
    );
    assert.ok(layout.stage.height > 150, `${size.name}: stage too short (${layout.stage.height})`);
    if (['landscape', 'wide-landscape', 'small-landscape'].includes(size.name)) {
      assert.ok(
        layout.controls.height <= 70,
        `${size.name}: touch landscape dock should be one row (${layout.controls.height})`
      );
    }
    assert.ok(
      Math.abs(layout.stage.width - layout.render.width) <= 1,
      `${size.name}: canvas backing width ${layout.render.width} != ${layout.stage.width}`
    );
    assert.ok(
      Math.abs(layout.stage.height - layout.render.height) <= 1,
      `${size.name}: canvas backing height ${layout.render.height} != ${layout.stage.height}`
    );
    assert.ok(
      layout.render.visibleW >= layout.render.boundsW,
      `${size.name}: fit should show the full track width`
    );
    assert.ok(
      layout.render.visibleH >= layout.render.boundsH,
      `${size.name}: fit should show the full track height`
    );

    const framing = layout.render.framing;
    assert.ok(framing, `${size.name}: fit should report projected bounds`);
    const margins = {
      left: framing.minX,
      right: layout.stage.width - framing.maxX,
      top: framing.minY,
      bottom: layout.stage.height - framing.maxY
    };
    assert.ok(
      Math.abs((framing.minX + framing.maxX) / 2 - layout.stage.width / 2) <= 1,
      `${size.name}: track should be horizontally centered in the stage`
    );
    assert.ok(
      Math.abs((framing.minY + framing.maxY) / 2 - layout.stage.height / 2) <= 1,
      `${size.name}: track should be vertically centered in the stage`
    );
    assert.ok(
      Math.min(margins.left, margins.right, margins.top, margins.bottom) >=
        layout.render.padding - 0.5,
      `${size.name}: track encroaches on compact padding: ${JSON.stringify(margins)}`
    );
    assert.ok(
      Math.abs(
        Math.min(margins.left, margins.right, margins.top, margins.bottom) -
          layout.render.padding
      ) <= 1,
      `${size.name}: track should fill the limiting stage dimension: ${JSON.stringify(margins)}`
    );
    const rotated = Math.abs(Math.abs(layout.render.rotation) - Math.PI / 2) < 0.01;
    assert.equal(
      rotated,
      layout.stage.height > layout.stage.width,
      `${size.name}: circuit should rotate with the stage aspect`
    );

    for (const control of layout.primary) {
      assert.notEqual(control.display, 'none', `${size.name}: ${control.id} hidden`);
      assert.ok(control.width >= 44, `${size.name}: ${control.id} width ${control.width}`);
      assert.ok(control.height >= 44, `${size.name}: ${control.id} height ${control.height}`);
      assert.ok(control.x >= layout.controls.x - 0.5, `${size.name}: ${control.id} left`);
      assert.ok(control.right <= layout.controls.right + 0.5, `${size.name}: ${control.id} right`);
      assert.ok(control.y >= layout.controls.y - 0.5, `${size.name}: ${control.id} top`);
      assert.ok(control.bottom <= layout.controls.bottom + 0.5, `${size.name}: ${control.id} bottom`);
    }
    assert.equal(layout.primary[0].fontSize, 16, `${size.name}: track select should be 16px`);

    if (size.name === 'portrait' || size.name === 'landscape') {
      await page.screenshot({ path: path.join(ARTIFACTS, `e2e-mobile-${size.name}.png`) });
    }
    assert.deepEqual(errors, [], size.name);
    await context.close();
  }
});

test('mobile fit and follow share the rotated stage framing', async () => {
  const { context, page, errors } = await openMobilePage({
    query: '?mode=headless&ui=1&track=grand-loop'
  });

  const portrait = await page.evaluate(() => {
    const h = Racer.harness;
    h.setCameraFollow(1);
    h.startGeneration();
    h.tick(300);

    const snapshot = () => {
      const stats = Racer.renderer.stats;
      const camera = stats.camera;
      return {
        mode: camera.mode,
        rotation: camera.rotation,
        padding: camera.padding,
        viewW: camera.viewW,
        viewH: camera.viewH,
        framing: stats.framing
      };
    };

    h.setCameraMode('fit');
    Racer.refreshView();
    const fit = snapshot();

    h.setCameraMode('follow');
    Racer.refreshView();
    const follow = snapshot();
    const leader = h.state.cars[h.state.leaderIndex];
    const point = Racer.renderer.project(leader.x, leader.y);
    return { fit, follow, point };
  });

  assert.equal(portrait.fit.mode, 'fit');
  assert.equal(portrait.follow.mode, 'follow');
  assert.ok(Math.abs(Math.abs(portrait.fit.rotation) - Math.PI / 2) < 0.01);
  assert.equal(portrait.follow.rotation, portrait.fit.rotation);
  assert.ok(portrait.point.x >= 0 && portrait.point.x <= portrait.follow.viewW);
  assert.ok(portrait.point.y >= 0 && portrait.point.y <= portrait.follow.viewH);
  const ff = portrait.follow.framing;
  const portraitPad = portrait.follow.padding;
  assert.ok(ff.minX <= portraitPad + 0.5, 'follow view should pad the left edge of the track');
  assert.ok(
    ff.maxX >= portrait.follow.viewW - portraitPad - 0.5,
    'follow view should pad the right edge of the track'
  );
  assert.ok(ff.minY <= portraitPad + 0.5, 'follow view should pad the top edge of the track');
  assert.ok(
    ff.maxY >= portrait.follow.viewH - portraitPad - 0.5,
    'follow view should pad the bottom edge of the track'
  );
  const f = portrait.fit.framing;
  assert.ok(Math.abs((f.minX + f.maxX) / 2 - portrait.fit.viewW / 2) <= 1);
  assert.ok(Math.abs((f.minY + f.maxY) / 2 - portrait.fit.viewH / 2) <= 1);
  assert.ok(Math.abs(f.minX - portrait.fit.padding) <= 1);
  assert.ok(Math.abs(portrait.fit.viewW - f.maxX - portrait.fit.padding) <= 1);

  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForFunction(
    () =>
      window.innerWidth === 844 &&
      Racer.renderer.stats.width === 844 &&
      Racer.renderer.stats.height < 400 &&
      Math.abs(Racer.renderer.stats.camera.rotation) < 0.01
  );

  const landscape = await page.evaluate(() => {
    const h = Racer.harness;
    const followRotation = Racer.renderer.stats.camera.rotation;
    h.setCameraMode('fit');
    Racer.refreshView();
    const stats = Racer.renderer.stats;
    const camera = stats.camera;
    const leader = h.state.cars[h.state.leaderIndex];
    h.setCameraMode('follow');
    Racer.refreshView();
    const point = Racer.renderer.project(leader.x, leader.y);
    const follow = Racer.renderer.stats;
    return {
      followRotation,
      rotation: camera.rotation,
      padding: camera.padding,
      viewW: camera.viewW,
      viewH: camera.viewH,
      framing: stats.framing,
      followFraming: follow.framing,
      followViewW: follow.camera.viewW,
      followViewH: follow.camera.viewH,
      followPadding: follow.camera.padding,
      followPoint: point
    };
  });

  assert.equal(landscape.followRotation, 0);
  assert.equal(landscape.rotation, 0);
  assert.ok(Math.abs((landscape.framing.minX + landscape.framing.maxX) / 2 - landscape.viewW / 2) <= 1);
  assert.ok(Math.abs((landscape.framing.minY + landscape.framing.maxY) / 2 - landscape.viewH / 2) <= 1);
  assert.ok(Math.abs(landscape.framing.minY - landscape.padding) <= 1);
  assert.ok(Math.abs(landscape.viewH - landscape.framing.maxY - landscape.padding) <= 1);
  assert.ok(landscape.followPoint.x >= 0 && landscape.followPoint.x <= landscape.followViewW);
  assert.ok(landscape.followPoint.y >= 0 && landscape.followPoint.y <= landscape.followViewH);
  const lf = landscape.followFraming;
  const landscapePad = landscape.followPadding;
  assert.ok(
    lf.minX <= landscapePad + 0.5 &&
      lf.maxX >= landscape.followViewW - landscapePad - 0.5 &&
      lf.minY <= landscapePad + 0.5 &&
      lf.maxY >= landscape.followViewH - landscapePad - 0.5,
    'landscape follow view should keep padding around the track bounds'
  );

  assert.deepEqual(errors, []);
  await context.close();
});

test('compact map, network, and run sheets work by touch and stay exclusive', async () => {
  const { context, page, errors } = await openMobilePage();
  await page.evaluate(() => {
    const h = Racer.harness;
    h.resetEvolution(4321);
    h.startGeneration();
    h.tick(240);
    Racer.refreshView();
  });

  const snap = () =>
    page.evaluate(() => {
      const box = (id) => {
        const node = document.getElementById(id);
        const rect = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          right: rect.right,
          bottom: rect.bottom,
          display: style.display
        };
      };
      const visibleTargets = (selector) =>
        Array.from(document.querySelectorAll(selector))
          .filter((node) => node.offsetParent !== null)
          .map((node) => {
            const rect = node.getBoundingClientRect();
            return { id: node.id, width: rect.width, height: rect.height };
          });
      const expanded = {};
      for (const id of ['btnMap', 'btnBrain', 'btnMore']) {
        expanded[id] = document.getElementById(id).getAttribute('aria-expanded');
      }
      const time = document.getElementById('selTime');
      const lap = document.getElementById('lapLimit');
      return {
        bodyClass: document.body.className,
        activeId: document.activeElement && document.activeElement.id,
        expanded,
        hud: box('hud'),
        stage: box('stage'),
        controls: box('controls'),
        map: box('mapPanel'),
        brain: box('brainPanel'),
        run: box('runSheet'),
        backdrop: box('sheetBackdrop'),
        lapWrapDisplay: getComputedStyle(document.getElementById('lapWrap')).display,
        timeFontSize: parseFloat(getComputedStyle(time).fontSize),
        lapFontSize: parseFloat(getComputedStyle(lap).fontSize),
        timeLabel: document.querySelector('#runSheet .field-label').textContent,
        mapStats: Object.assign({}, Racer.minimap.stats),
        brainStats: Object.assign({}, Racer.brainView.stats),
        viewport: { width: window.innerWidth, height: window.innerHeight },
        runTargets: visibleTargets('#runSheet button, #runSheet select, #runSheet input'),
        brainTargets: visibleTargets('#brainPanel button'),
        mapTargets: visibleTargets('#mapPanel button')
      };
    });

  let state = await snap();
  assert.equal(state.bodyClass.includes('sheet-open'), false);

  await page.tap('#btnMap');
  await page.waitForTimeout(80);
  state = await snap();
  assert.match(state.bodyClass, /\bmap-open\b/);
  assert.match(state.bodyClass, /\bsheet-open\b/);
  assert.equal(state.map.display, 'block');
  assert.equal(state.brain.display, 'none');
  assert.equal(state.run.display, 'none');
  assert.ok(state.map.bottom <= state.controls.y - 4, 'map should sit above the dock');
  assert.ok(state.map.y >= state.hud.bottom, 'map should sit below the header');
  assert.ok(state.map.x >= 0 && state.map.right <= state.viewport.width);
  assert.notEqual(state.backdrop.display, 'none');
  assert.ok(state.backdrop.bottom <= state.controls.y + 1, 'backdrop should stop at the dock');
  assert.equal(state.expanded.btnMap, 'true');
  assert.equal(state.expanded.btnBrain, 'false');
  assert.equal(state.expanded.btnMore, 'false');
  assert.ok(state.mapStats.width > 0 && state.mapStats.cars > 0, 'minimap should draw cars');
  assert.ok(state.mapTargets.every((target) => target.height >= 44 && target.width >= 44));
  await page.screenshot({ path: path.join(ARTIFACTS, 'e2e-mobile-map.png') });

  await page.tap('#btnBrain');
  await page.waitForTimeout(100);
  state = await snap();
  assert.match(state.bodyClass, /\bbrain-open\b/);
  assert.match(state.bodyClass, /\bsheet-open\b/);
  assert.doesNotMatch(state.bodyClass, /\bmap-open\b/);
  assert.equal(state.map.display, 'none');
  assert.equal(state.brain.display, 'flex');
  assert.equal(state.run.display, 'none');
  assert.ok(state.brain.bottom <= state.controls.y - 4, 'network should sit above the dock');
  assert.ok(state.brain.y >= state.hud.bottom, 'network should sit below the header');
  assert.ok(state.brain.x >= 0 && state.brain.right <= state.viewport.width);
  assert.equal(state.expanded.btnMap, 'false');
  assert.equal(state.expanded.btnBrain, 'true');
  assert.equal(state.expanded.btnMore, 'false');
  assert.equal(state.brainStats.nodes, 43);
  assert.equal(state.brainStats.edges, 420);
  assert.ok(state.brainTargets.length >= 1, 'network header controls should be visible');
  assert.ok(state.brainTargets.every((target) => target.height >= 44 && target.width >= 44));
  await page.screenshot({ path: path.join(ARTIFACTS, 'e2e-mobile-brain.png') });

  await page.tap('#btnBrain');
  await page.waitForTimeout(60);
  state = await snap();
  assert.equal(state.bodyClass.includes('sheet-open'), false);
  assert.equal(state.brain.display, 'none');
  assert.equal(state.activeId, 'btnBrain');

  await page.tap('#btnMore');
  await page.waitForTimeout(80);
  state = await snap();
  assert.match(state.bodyClass, /\bmore-open\b/);
  assert.match(state.bodyClass, /\bsheet-open\b/);
  assert.equal(state.map.display, 'none');
  assert.equal(state.brain.display, 'none');
  assert.equal(state.run.display, 'block');
  assert.ok(state.run.bottom <= state.controls.y - 4, 'run sheet should sit above the dock');
  assert.ok(state.run.y >= state.hud.bottom, 'run sheet should sit below the header');
  assert.ok(state.run.x >= 0 && state.run.right <= state.viewport.width);
  assert.equal(state.expanded.btnMore, 'true');
  assert.equal(state.expanded.btnBrain, 'false');
  assert.equal(state.timeLabel, 'Time limit');
  assert.equal(state.timeFontSize, 16);
  assert.equal(state.lapWrapDisplay, 'none');
  for (const id of ['selTime', 'btnRestart', 'btnSave', 'btnRestore']) {
    const target = state.runTargets.find((item) => item.id === id);
    assert.ok(target, `${id} should be visible in the run sheet`);
    assert.ok(target.width >= 44 && target.height >= 44, `${id} target too small`);
  }

  await page.selectOption('#selTime', 'unlimited');
  await page.waitForTimeout(80);
  state = await snap();
  assert.equal(state.lapWrapDisplay, 'flex');
  assert.equal(state.lapFontSize, 16);
  const lapTarget = state.runTargets.find((item) => item.id === 'lapLimit');
  assert.ok(lapTarget, 'lap input should be visible when unlimited');
  assert.ok(lapTarget.height >= 44 && lapTarget.width >= 44);
  assert.ok(state.run.y >= state.hud.bottom);
  await page.screenshot({ path: path.join(ARTIFACTS, 'e2e-mobile-more.png') });

  await page.tap('#btnMap');
  await page.waitForTimeout(80);
  state = await snap();
  assert.match(state.bodyClass, /\bmap-open\b/);
  assert.doesNotMatch(state.bodyClass, /\bmore-open\b/);
  assert.equal(state.run.display, 'none');
  assert.equal(state.map.display, 'block');

  await page.tap('#btnMap');
  await page.waitForTimeout(60);
  state = await snap();
  assert.equal(state.bodyClass.includes('sheet-open'), false);
  assert.equal(state.map.display, 'none');
  assert.equal(state.backdrop.display, 'none');
  assert.equal(state.activeId, 'btnMap');
  assert.equal(state.hud.y, 0);

  await page.tap('#btnMore');
  await page.waitForTimeout(60);
  const backdropPoint = await page.evaluate(() => {
    const stage = document.getElementById('stage').getBoundingClientRect();
    return { x: window.innerWidth / 2, y: stage.top + Math.min(120, stage.height / 2) };
  });
  await page.touchscreen.tap(backdropPoint.x, backdropPoint.y);
  await page.waitForTimeout(60);
  state = await snap();
  assert.equal(state.bodyClass.includes('sheet-open'), false);
  assert.equal(state.run.display, 'none');

  await page.tap('#btnMore');
  await page.waitForTimeout(60);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(60);
  state = await snap();
  assert.equal(state.bodyClass.includes('sheet-open'), false);
  assert.equal(state.run.display, 'none');
  assert.equal(state.activeId, 'btnMore');

  assert.deepEqual(errors, []);
  await context.close();
});

test('tune panel edits live parameters and restarts only on shape changes', { timeout: 120000 }, async () => {
  const { page, errors } = await openPage('?mode=headless&ui=1&brain=0');
  await page.click('#btnTune');
  await page.waitForTimeout(80);

  let state = await page.evaluate(() => {
    const panel = document.getElementById('tunePanel');
    const rect = panel.getBoundingClientRect();
    return {
      bodyClass: document.body.className,
      display: getComputedStyle(panel).display,
      expanded: document.getElementById('btnTune').getAttribute('aria-expanded'),
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right },
      viewport: { width: window.innerWidth, height: window.innerHeight },
      controls: document.querySelectorAll('#tuneBody input, #tuneBody select').length,
      crossRate: document.getElementById('tune-ga-crossoverRate').value,
      activation: document.getElementById('tune-nn-activation').value,
      widthSliders: document.querySelectorAll('[id^="tune-nn-width-"]').length,
      noteText: document.getElementById('tuneBody').innerText,
      hasTitle: !!document.querySelector('#tunePanel .hud-title'),
      summaries: Array.from(document.querySelectorAll('#tuneBody summary'), (node) => node.textContent),
      arrowContent: getComputedStyle(document.querySelector('#tuneBody summary'), '::before').content,
      inputGrids: document.querySelectorAll('#tunePanel .tune-toggle-grid').length,
      inputGridToggles: document.querySelectorAll('#tunePanel .tune-toggle-grid input[type="checkbox"]').length,
      missingTips: Array.from(document.querySelectorAll('#tuneBody input, #tuneBody select'))
        .filter((node) => !(node.closest('.tune-row, .tune-toggle') || node).title).length,
      populationTip: document.querySelector('#tune-ga-population').closest('.tune-row').title,
      body: (() => {
        const body = document.getElementById('tuneBody');
        return { client: body.clientHeight, scroll: body.scrollHeight };
      })(),
      buttonOrder: Array.from(document.querySelectorAll('.control-views button'))
        .filter((node) => getComputedStyle(node).display !== 'none')
        .map((node) => node.id)
    };
  });
  assert.match(state.bodyClass, /\btune-open\b/);
  assert.equal(state.display, 'flex');
  assert.equal(state.expanded, 'true');
  assert.ok(state.rect.x >= 0 && state.rect.right <= state.viewport.width);
  assert.ok(state.rect.y >= 0 && state.rect.y + state.rect.height <= state.viewport.height);
  assert.ok(state.controls >= 25, `expected tuning controls, got ${state.controls}`);
  assert.equal(state.crossRate, '0.9');
  assert.equal(state.activation, 'tanh');
  assert.equal(state.widthSliders, 2);
  assert.match(state.noteText, /restart the run/);
  assert.match(state.noteText, /\u00b0 ray/);
  assert.equal(state.hasTitle, false, 'TUNE heading should be removed');
  assert.deepEqual(state.summaries, ['EVOLUTION', 'BRAIN', 'INPUTS', 'CAR']);
  assert.equal(state.arrowContent, 'none', 'section headers should not show a marker dot');
  assert.equal(state.inputGrids, 1, 'all input toggles should share one grid');
  assert.equal(state.inputGridToggles, 11);
  assert.equal(state.missingTips, 0, 'every control should have an explanatory tooltip');
  assert.deepEqual(state.buttonOrder.slice(-2), ['btnBrain', 'btnTune'], 'Tune should sit next to Network');
  assert.match(state.populationTip, /cars evaluated each generation/i);
  assert.ok(state.body.scroll <= state.body.client + 0.5, `panel should fit at 1280x800: ${state.body.scroll} > ${state.body.client}`);
  await page.screenshot({ path: path.join(ARTIFACTS, 'e2e-tune-desktop.png') });

  await page.click('#tune-ga-crossover');
  state = await page.evaluate(() => ({
    crossover: Racer.config.ga.crossover,
    disabled: document.getElementById('tune-ga-crossoverRate').disabled,
    restarted: Racer.harness.state.gen
  }));
  assert.equal(state.crossover, false);
  assert.equal(state.disabled, true);
  await page.click('#tune-ga-crossover');
  assert.equal(await page.evaluate(() => Racer.config.ga.crossover), true);
  assert.equal(await page.evaluate(() => document.getElementById('tune-ga-crossoverRate').disabled), false);

  await page.evaluate(() => {
    window.__evolverBefore = Racer.harness.evolver;
    const slider = document.getElementById('tune-ga-mutationRate');
    slider.value = '0.2';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  });
  state = await page.evaluate(() => ({
    rate: Racer.config.ga.mutationRate,
    sameEvolver: Racer.harness.evolver === window.__evolverBefore,
    readout: document.querySelector('#tune-ga-mutationRate').parentElement.querySelector('.tune-value').textContent
  }));
  assert.equal(state.rate, 0.2);
  assert.equal(state.sameEvolver, true);
  assert.equal(state.readout, '20%');

  await page.selectOption('#tune-nn-activation', 'relu');
  state = await page.evaluate(() => ({
    activation: Racer.config.nn.hiddenActivation,
    sameEvolver: Racer.harness.evolver === window.__evolverBefore
  }));
  assert.equal(state.activation, 'relu');
  assert.equal(state.sameEvolver, true);

  await page.click('#tune-input-ray-0');
  await page.waitForTimeout(80);
  state = await page.evaluate(() => ({
    rayEnabled: Racer.config.nn.inputs.rays[0],
    inputSize: Racer.nn.inputSize(Racer.config),
    inputKeys: Racer.nn.inputSpecs(Racer.config).map((spec) => spec.key),
    gen: Racer.harness.state.gen,
    restarted: Racer.harness.evolver !== window.__evolverBefore,
    toast: document.getElementById('popStatus').textContent,
    checked: document.getElementById('tune-input-ray-0').checked
  }));
  assert.equal(state.rayEnabled, false);
  assert.equal(state.inputSize, 11);
  assert.equal(state.inputKeys.includes('ray:0'), false);
  assert.equal(state.gen, 0);
  assert.equal(state.restarted, true);
  assert.match(state.toast, /restarted/);
  assert.equal(state.checked, false);

  const brainAfterToggle = await page.evaluate(() => {
    Racer.harness.startGeneration();
    Racer.harness.tick(60);
    const brain = Racer.harness.getLeaderBrain();
    return { labels: brain.labels, signed: brain.inputSigned, inputs: Array.from(brain.inputs) };
  });
  assert.equal(brainAfterToggle.labels.length, 11);
  assert.equal(brainAfterToggle.labels.includes('-70\u00b0'), false);
  assert.equal(brainAfterToggle.signed.length, 11);
  assert.equal(brainAfterToggle.inputs.length, 11);

  await page.click('#btnTuneRandom');
  await page.waitForTimeout(120);
  state = await page.evaluate(() => {
    const tuning = Racer.harness.getTuning();
    const ranges = Racer.tuning.ranges;
    return {
      tuning,
      ranges,
      popSlider: Number(document.getElementById('tune-ga-population').value),
      widthSliders: document.querySelectorAll('[id^="tune-nn-width-"]').length,
      toast: document.getElementById('popStatus').textContent
    };
  });
  assert.equal(state.popSlider, state.tuning.ga.population);
  assert.equal(state.widthSliders, state.tuning.nn.hidden.length);
  assert.ok(state.tuning.ga.population >= state.ranges.population[0]);
  assert.ok(state.tuning.car.maxSpeed <= state.ranges.maxSpeed[1]);
  assert.match(state.toast, /Randomized/);

  await page.click('#btnTuneReset');
  await page.waitForTimeout(120);
  state = await page.evaluate(() => ({
    tuning: Racer.harness.getTuning(),
    activation: document.getElementById('tune-nn-activation').value,
    rayChecked: document.getElementById('tune-input-ray-0').checked,
    toast: document.getElementById('popStatus').textContent
  }));
  assert.equal(state.tuning.ga.population, 100);
  assert.equal(state.tuning.ga.mutationRate, 0.08);
  assert.deepEqual(state.tuning.nn.hidden, [16, 12]);
  assert.equal(state.tuning.nn.hiddenActivation, 'tanh');
  assert.equal(state.tuning.nn.inputs.rays.every(Boolean), true);
  assert.equal(state.tuning.sensors.range, 180);
  assert.equal(state.tuning.sim.decisionEvery, 2);
  assert.equal(state.tuning.car.maxSpeed, 340);
  assert.equal(state.activation, 'tanh');
  assert.equal(state.rayChecked, true);
  assert.match(state.toast, /Defaults restored/);

  await page.click('#btnBrain');
  state = await page.evaluate(() => ({
    brain: getComputedStyle(document.getElementById('brainPanel')).display,
    tune: getComputedStyle(document.getElementById('tunePanel')).display,
    bodyClass: document.body.className
  }));
  assert.notEqual(state.brain, 'none');
  assert.equal(state.tune, 'none');
  assert.doesNotMatch(state.bodyClass, /\btune-open\b/);
  await page.click('#btnTune');
  state = await page.evaluate(() => ({
    brain: getComputedStyle(document.getElementById('brainPanel')).display,
    tune: getComputedStyle(document.getElementById('tunePanel')).display
  }));
  assert.equal(state.brain, 'none');
  assert.notEqual(state.tune, 'none');

  assert.deepEqual(errors, []);
  await page.close();
});

test('compact tune sheet is touch friendly, exclusive, and dismissible', { timeout: 120000 }, async () => {
  const { context, page, errors } = await openMobilePage();
  const measure = () =>
    page.evaluate(() => {
      const box = (id) => {
        const rect = document.getElementById(id).getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, bottom: rect.bottom, right: rect.right, display: getComputedStyle(document.getElementById(id)).display };
      };
      const expanded = {};
      for (const id of ['btnTune', 'btnMap', 'btnBrain', 'btnMore']) {
        expanded[id] = document.getElementById(id).getAttribute('aria-expanded');
      }
      const targets = Array.from(document.querySelectorAll('#tunePanel button, #tunePanel .tune-toggle, #tunePanel select, #tunePanel input[type="range"]'))
        .filter((node) => node.offsetParent !== null)
        .map((node) => {
          const rect = node.getBoundingClientRect();
          return { id: node.id || node.className, width: rect.width, height: rect.height };
        });
      return {
        bodyClass: document.body.className,
        activeId: document.activeElement && document.activeElement.id,
        hud: box('hud'),
        controls: box('controls'),
        tune: box('tunePanel'),
        map: box('mapPanel'),
        brain: box('brainPanel'),
        run: box('runSheet'),
        backdrop: box('sheetBackdrop'),
        expanded,
        targets,
        viewport: { width: window.innerWidth, height: window.innerHeight, scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight }
      };
    });

  await page.tap('#btnTune');
  await page.waitForTimeout(100);
  let state = await measure();
  assert.match(state.bodyClass, /\btune-open\b/);
  assert.match(state.bodyClass, /\bsheet-open\b/);
  assert.equal(state.tune.display, 'flex');
  assert.equal(state.map.display, 'none');
  assert.equal(state.brain.display, 'none');
  assert.equal(state.run.display, 'none');
  assert.equal(state.expanded.btnTune, 'true');
  assert.equal(state.expanded.btnMap, 'false');
  assert.ok(state.tune.bottom <= state.controls.y - 4, 'tune should sit above the dock');
  assert.ok(state.tune.y >= state.hud.bottom - 0.5, 'tune should sit below the header');
  assert.ok(state.tune.x >= 0 && state.tune.right <= state.viewport.width);
  assert.ok(state.viewport.scrollWidth <= state.viewport.width);
  assert.ok(state.viewport.scrollHeight <= state.viewport.height);
  assert.notEqual(state.backdrop.display, 'none');
  assert.ok(state.targets.length >= 12, `expected touch targets, got ${state.targets.length}`);
  for (const target of state.targets) {
    assert.ok(target.width >= 44 && target.height >= 44, `${target.id} too small: ${target.width}x${target.height}`);
  }
  const adjacency = await page.evaluate(() => {
    const brain = document.getElementById('btnBrain').getBoundingClientRect();
    const tune = document.getElementById('btnTune').getBoundingClientRect();
    const map = document.getElementById('btnMap').getBoundingClientRect();
    return {
      order: Array.from(document.querySelectorAll('.control-views button')).map((node) => node.id),
      sameRow: Math.abs(brain.top - tune.top) < 1,
      toRight: tune.left >= brain.right - 1,
      mapBefore: map.right <= brain.left + 1
    };
  });
  assert.deepEqual(adjacency.order, ['btnCamera', 'btnMap', 'btnBrain', 'btnTune', 'btnMore']);
  assert.equal(adjacency.sameRow, true);
  assert.equal(adjacency.toRight, true);
  assert.equal(adjacency.mapBefore, true);
  await page.screenshot({ path: path.join(ARTIFACTS, 'e2e-mobile-tune.png') });

  await page.tap('#btnTune');
  await page.waitForTimeout(80);
  state = await measure();
  assert.doesNotMatch(state.bodyClass, /\btune-open\b/);
  assert.doesNotMatch(state.bodyClass, /\bsheet-open\b/);
  assert.equal(state.tune.display, 'none');
  assert.equal(state.activeId, 'btnTune');

  await page.tap('#btnMap');
  await page.waitForTimeout(80);
  await page.tap('#btnTune');
  await page.waitForTimeout(100);
  state = await measure();
  assert.doesNotMatch(state.bodyClass, /\bmap-open\b/);
  assert.match(state.bodyClass, /\btune-open\b/);
  assert.equal(state.map.display, 'none');
  assert.equal(state.expanded.btnMap, 'false');
  assert.equal(state.expanded.btnTune, 'true');

  await page.tap('#tune-input-speed');
  await page.waitForTimeout(100);
  state = await page.evaluate(() => ({
    speed: Racer.config.nn.inputs.speed,
    gen: Racer.harness.state.gen,
    toast: document.getElementById('popStatus').textContent,
    checked: document.getElementById('tune-input-speed').checked
  }));
  assert.equal(state.speed, false);
  assert.equal(state.gen, 0);
  assert.match(state.toast, /restarted/);
  assert.equal(state.checked, false);

  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
  state = await measure();
  assert.doesNotMatch(state.bodyClass, /\btune-open\b/);
  assert.equal(state.tune.display, 'none');
  assert.equal(state.activeId, 'btnTune');

  assert.deepEqual(errors, []);
  await context.close();
});

test('tune panel fits tall screens and keeps values clear of the scrollbar', { timeout: 120000 }, async () => {
  async function measureAt(width, height) {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.stack || error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.goto(`${baseUrl}/dist/dev.html?mode=headless&ui=1&brain=0`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.Racer && window.Racer.ready);
    await page.click('#btnTune');
    await page.waitForTimeout(80);
    const result = await page.evaluate(() => {
      const body = document.getElementById('tuneBody');
      const style = getComputedStyle(body);
      const rect = body.getBoundingClientRect();
      const values = Array.from(document.querySelectorAll('.tune-value'), (node) => node.getBoundingClientRect());
      return {
        clientHeight: body.clientHeight,
        scrollHeight: body.scrollHeight,
        scrollbarGutter: style.scrollbarGutter,
        paddingRight: parseFloat(style.paddingRight),
        bodyRight: rect.right,
        maxValueRight: Math.max(...values.map((item) => item.right)),
        panelRect: (() => {
          const panel = document.getElementById('tunePanel').getBoundingClientRect();
          return { top: panel.top, bottom: panel.bottom, right: panel.right };
        })(),
        dockTop: document.getElementById('controls').getBoundingClientRect().top
      };
    });
    await page.close();
    return { result, errors };
  }

  for (const size of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }]) {
    const { result, errors } = await measureAt(size.width, size.height);
    assert.ok(
      result.scrollHeight <= result.clientHeight + 0.5,
      `${size.width}x${size.height}: tune panel should not scroll (${result.scrollHeight} > ${result.clientHeight})`
    );
    assert.ok(result.panelRect.bottom <= result.dockTop - 4, 'panel should stay above the dock');
    assert.deepEqual(errors, []);
  }

  const short = await measureAt(1280, 620);
  assert.ok(short.result.scrollHeight > short.result.clientHeight, 'short viewport should scroll');
  assert.equal(short.result.scrollbarGutter, 'stable');
  assert.ok(short.result.paddingRight >= 10, `padding right ${short.result.paddingRight}`);
  assert.ok(
    short.result.maxValueRight <= short.result.bodyRight - short.result.paddingRight + 0.5,
    `values overlap the reserved gutter: ${short.result.maxValueRight} > ${short.result.bodyRight}`
  );
  assert.deepEqual(short.errors, []);
});

test('desktop fit keeps every track clear of the bottom controls dock', { timeout: 120000 }, async () => {
  const tracks = [
    'circuit',
    'grand-loop',
    'narrows',
    'bale-run',
    'twisted-snake',
    'kaleidoscope',
    'hairball',
    'maelstrom',
    'mountain-pass'
  ];
  for (const size of [
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
    { width: 900, height: 800 }
  ]) {
    const page = await browser.newPage({ viewport: size });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.stack || error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.goto(`${baseUrl}/dist/dev.html?mode=headless&ui=1&brain=0`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.Racer && window.Racer.ready);

    const measures = await page.evaluate((ids) => {
      const results = [];
      for (const id of ids) {
        const h = Racer.harness;
        h.setTrackById(id, { cameraMode: 'fit' });
        h.setCameraMode('fit');
        Racer.refreshView();
        const stats = Racer.renderer.stats;
        const controls = document.getElementById('controls').getBoundingClientRect();
        results.push({
          id,
          framing: stats.framing,
          padding: stats.camera.padding,
          insets: stats.camera.insets,
          rotation: stats.camera.rotation,
          controlsTop: controls.top,
          controlsHeight: controls.height,
          gap: Racer.config.render.fitDockGap
        });
      }
      return results;
    }, tracks);

    for (const item of measures) {
      assert.ok(item.insets.bottom > 0, `${size.width}x${size.height} ${item.id}: expected dock inset`);
      assert.ok(
        item.framing.minY >= item.padding - 0.5,
        `${size.width}x${size.height} ${item.id}: top padding ${item.framing.minY}`
      );
      assert.ok(
        item.framing.minX >= item.padding - 0.5 &&
          item.framing.maxX <= size.width - item.padding + 0.5,
        `${size.width}x${size.height} ${item.id}: side bounds`
      );
      assert.ok(
        item.framing.maxY <= item.controlsTop - item.gap + 0.5,
        `${size.width}x${size.height} ${item.id}: track bottom ${item.framing.maxY} under dock ${item.controlsTop}`
      );
      assert.ok(
        Math.abs((item.framing.minX + item.framing.maxX) / 2 - size.width / 2) <= 1,
        `${size.width}x${size.height} ${item.id}: should remain horizontally centered`
      );
    }

    if (size.width === 900) {
      const before = measures.find((item) => item.id === 'maelstrom');
      await page.keyboard.press('m');
      await page.evaluate(() => {
        Racer.harness.setTrackById('maelstrom', { cameraMode: 'fit' });
        Racer.harness.setCameraMode('fit');
        Racer.refreshView();
      });
      const after = await page.evaluate(() => {
        const stats = Racer.renderer.stats;
        const controls = document.getElementById('controls').getBoundingClientRect();
        return {
          framing: stats.framing,
          inset: stats.camera.insets.bottom,
          controlsTop: controls.top,
          controlsHeight: controls.height,
          gap: Racer.config.render.fitDockGap,
          mapDisplay: getComputedStyle(document.getElementById('mapPanel')).display
        };
      });
      assert.equal(after.mapDisplay, 'none');
      assert.ok(after.controlsHeight <= before.controlsHeight);
      assert.ok(after.framing.maxY <= after.controlsTop - after.gap + 0.5);
      assert.ok(after.inset <= before.insets.bottom + 0.5);
    }

    if (size.width === 1280) {
      await page.evaluate(() => {
        Racer.harness.setTrackById('maelstrom', { cameraMode: 'fit' });
        Racer.harness.setCameraMode('fit');
        Racer.refreshView();
      });
      await page.screenshot({ path: path.join(ARTIFACTS, 'e2e-fit-desktop-maelstrom.png') });
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test('switching between compact and desktop layouts resets panels and reflows the canvas', async () => {
  const { page, errors } = await openPage('?mode=headless&ui=1&brain=0');
  await page.waitForTimeout(150);

  const measure = () =>
    page.evaluate(() => {
      const box = (id) => {
        const node = document.getElementById(id);
        const rect = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          right: rect.right,
          bottom: rect.bottom,
          display: style.display
        };
      };
      return {
        compact: matchMedia('(max-width: 860px), (pointer: coarse) and (max-width: 1366px)').matches,
        bodyClass: document.body.className,
        app: box('app'),
        hud: box('hud'),
        stage: box('stage'),
        controls: box('controls'),
        map: box('mapPanel'),
        brain: box('brainPanel'),
        run: box('runSheet'),
        more: box('btnMore'),
        mapButton: box('btnMap'),
        time: box('selTime'),
        dockHeight: getComputedStyle(document.documentElement).getPropertyValue('--mobile-dock-height'),
        appHeight: getComputedStyle(document.documentElement).getPropertyValue('--app-height'),
        visualViewport: {
          height: window.visualViewport ? window.visualViewport.height : window.innerHeight,
          offsetTop: window.visualViewport ? window.visualViewport.offsetTop : 0
        },
        render: {
          width: Racer.renderer.stats.width,
          height: Racer.renderer.stats.height
        },
        viewport: { width: window.innerWidth, height: window.innerHeight }
      };
    });

  const assertViewportFill = (state) => {
    assert.ok(
      Math.abs(state.app.height - state.visualViewport.height) <= 1,
      `app height ${state.app.height} != visual viewport ${state.visualViewport.height}`
    );
    assert.ok(
      Math.abs(parseFloat(state.appHeight) - state.visualViewport.height) <= 1,
      `app height variable ${state.appHeight} != visual viewport ${state.visualViewport.height}`
    );
    assert.ok(Math.abs(state.app.y - state.visualViewport.offsetTop) <= 1);
  };

  const desktop = await measure();
  assertViewportFill(desktop);
  assert.equal(desktop.compact, false);
  assert.match(desktop.bodyClass, /\bmap-open\b/);
  assert.equal(desktop.map.display, 'block');
  assert.equal(desktop.more.display, 'none');
  assert.equal(desktop.mapButton.display, 'none');
  assert.notEqual(desktop.time.display, 'none');
  assert.ok(desktop.controls.height <= 60, `desktop controls wrapped: ${desktop.controls.height}`);
  assert.equal(desktop.render.width, 1280);
  assert.equal(desktop.render.height, 800);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(
    () => !document.body.classList.contains('map-open') && window.innerWidth === 390
  );
  await page.waitForTimeout(100);
  let state = await measure();
  assertViewportFill(state);
  assert.equal(state.compact, true);
  assert.doesNotMatch(state.bodyClass, /\bmap-open\b/);
  assert.doesNotMatch(state.bodyClass, /\bsheet-open\b/);
  assert.equal(state.map.display, 'none');
  assert.equal(state.brain.display, 'none');
  assert.notEqual(state.more.display, 'none');
  assert.notEqual(state.mapButton.display, 'none');
  assert.ok(state.stage.y >= state.hud.bottom - 0.5);
  assert.ok(state.stage.bottom <= state.controls.y + 0.5);
  assert.ok(Math.abs(state.render.width - state.stage.width) <= 1);
  assert.ok(Math.abs(state.render.height - state.stage.height) <= 1);
  assert.equal(state.dockHeight.trim(), `${Math.ceil(state.controls.height)}px`);

  await page.click('#btnMore');
  await page.waitForTimeout(60);
  assert.match(await page.evaluate(() => document.body.className), /\bmore-open\b/);

  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForFunction(
    () => window.innerWidth === 844 && Racer.renderer.stats.width === 844 && Racer.renderer.stats.height < 400
  );
  await page.waitForTimeout(100);
  state = await measure();
  assertViewportFill(state);
  assert.equal(state.compact, true);
  assert.match(state.bodyClass, /\bmore-open\b/, 'rotation within compact should keep the sheet open');
  assert.equal(state.run.display, 'block');
  assert.ok(state.controls.height <= 115, `compact dock too tall: ${state.controls.height}`);
  assert.ok(state.run.bottom <= state.controls.y - 4);
  assert.ok(state.run.y >= 0 && state.run.x >= 0 && state.run.right <= state.viewport.width);
  assert.ok(Math.abs(state.render.height - state.stage.height) <= 1);

  await page.click('#btnMore');
  await page.waitForTimeout(60);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForFunction(
    () => document.body.classList.contains('map-open') && !document.body.classList.contains('sheet-open')
  );
  await page.waitForTimeout(100);
  state = await measure();
  assertViewportFill(state);
  assert.equal(state.compact, false);
  assert.match(state.bodyClass, /\bmap-open\b/);
  assert.equal(state.map.display, 'block');
  assert.equal(state.run.display, 'contents');
  assert.notEqual(state.time.display, 'none');
  assert.ok(state.controls.height <= 60);
  assert.equal(state.render.width, 1280);
  assert.equal(state.render.height, 800);

  await page.click('#btnBrain');
  await page.waitForTimeout(60);
  state = await measure();
  assert.equal(state.brain.display, 'block');
  assert.equal(state.map.display, 'block');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(
    () =>
      window.innerWidth === 390 &&
      !document.body.classList.contains('brain-open') &&
      !document.body.classList.contains('map-open') &&
      !document.body.classList.contains('sheet-open')
  );
  await page.waitForTimeout(100);
  state = await measure();
  assertViewportFill(state);
  assert.equal(state.compact, true);
  assert.equal(state.brain.display, 'none');
  assert.equal(state.map.display, 'none');
  assert.ok(state.stage.y >= state.hud.bottom - 0.5);
  assert.ok(state.stage.bottom <= state.controls.y + 0.5);

  assert.deepEqual(errors, []);
  await page.close();
});

test('free-drive race page drives with arrow keys and supports restart, tracks, and pause', { timeout: 120000 }, async () => {
  const fileUrl = pathToFileURL(path.join(__dirname, '..', 'dist', 'human.html')).href + '?track=circuit&grip=0.3';
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  const failures = [];
  page.on('pageerror', (error) => errors.push(error.stack || error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('requestfailed', (request) => failures.push(request.url()));

  await page.goto(fileUrl, { waitUntil: 'load' });
  await page.waitForFunction(() => window.Racer && window.Racer.ready);

  let state = await page.evaluate(() => ({
    mode: Racer.harness.state.mode,
    trackId: Racer.harness.state.track.id,
    cars: Racer.harness.state.cars.length,
    scripts: document.querySelectorAll('script[src]').length,
    stylesheets: document.querySelectorAll('link[rel="stylesheet"]').length,
    inlineScripts: document.querySelectorAll('script:not([src])').length,
    touchDisplay: getComputedStyle(document.querySelector('.touch-controls')).display,
    start: { x: Racer.track.startX, y: Racer.track.startY },
    grip: Racer.config.car.surfaceGrip,
    gripLabel: document.getElementById('gripValue').textContent
  }));
  assert.equal(state.mode, 'manual');
  assert.equal(state.trackId, 'circuit');
  assert.equal(state.cars, 1);
  assert.equal(state.grip, 0.3);
  assert.equal(state.gripLabel, '0.30');
  assert.equal(state.scripts, 0);
  assert.equal(state.stylesheets, 0);
  assert.ok(state.inlineScripts > 0);
  assert.equal(state.touchDisplay, 'none');

  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(500);
  await page.keyboard.up('ArrowUp');
  const driven = await page.evaluate(() => {
    const car = Racer.harness.state.cars[0];
    return { speed: car.speed, progress: car.maxProgress, alive: car.alive };
  });
  assert.ok(driven.speed > 20, `speed ${driven.speed}`);
  assert.ok(driven.progress > 5, `progress ${driven.progress}`);
  assert.equal(driven.alive, true);

  await page.keyboard.press('KeyR');
  await page.waitForTimeout(80);
  state = await page.evaluate(() => {
    const car = Racer.harness.state.cars[0];
    return {
      x: car.x,
      y: car.y,
      speed: car.speed,
      time: Racer.harness.state.simTime,
      startX: Racer.track.startX,
      startY: Racer.track.startY
    };
  });
  assert.equal(state.speed, 0);
  assert.ok(
    Math.hypot(state.x - state.startX, state.y - state.startY) < 5,
    'restart should reset to start'
  );

  await page.keyboard.down('ArrowUp');
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(400);
  await page.keyboard.up('ArrowRight');
  await page.keyboard.up('ArrowUp');
  const turning = await page.evaluate(() => {
    const car = Racer.harness.state.cars[0];
    return {
      steer: car.steer,
      heading: car.heading,
      held: Racer.race.held,
      startHeading: Racer.track.startHeading
    };
  });
  assert.ok(turning.steer > 0.1, `steer ${turning.steer}`);
  assert.ok(Math.abs(turning.heading - turning.startHeading) > 0.1, 'right arrow should turn the car');
  assert.deepEqual(turning.held, { left: false, right: false, gas: false, brake: false });

  await page.keyboard.press('KeyR');
  await page.waitForTimeout(60);
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(450);
  const beforeBrake = await page.evaluate(() => Racer.harness.state.cars[0].speed);
  await page.keyboard.up('ArrowUp');
  await page.keyboard.down('ArrowDown');
  await page.waitForTimeout(300);
  await page.keyboard.up('ArrowDown');
  const afterBrake = await page.evaluate(() => Racer.harness.state.cars[0].speed);
  assert.ok(afterBrake < beforeBrake - 20, `brake should slow ${beforeBrake} -> ${afterBrake}`);

  await page.selectOption('#selTrack', 'mountain-pass');
  await page.waitForTimeout(150);
  state = await page.evaluate(() => ({
    trackId: Racer.harness.state.track.id,
    mode: Racer.harness.state.mode,
    cars: Racer.harness.state.cars.length,
    x: Racer.harness.state.cars[0].x,
    startX: Racer.track.startX
  }));
  assert.equal(state.trackId, 'mountain-pass');
  assert.equal(state.mode, 'manual');
  assert.equal(state.cars, 1);
  assert.ok(Math.abs(state.x - state.startX) < 5);

  await page.click('#btnRacePause');
  await page.waitForTimeout(60);
  const pausedAt = await page.evaluate(() => Racer.harness.state.simTime);
  await page.waitForTimeout(250);
  const pausedStill = await page.evaluate(() => ({
    time: Racer.harness.state.simTime,
    paused: Racer.race.paused,
    label: document.getElementById('btnRacePause').textContent
  }));
  assert.equal(pausedStill.paused, true);
  assert.equal(pausedStill.label, 'Resume');
  assert.ok(Math.abs(pausedStill.time - pausedAt) < 0.02, 'simulation should not advance while paused');
  await page.click('#btnRacePause');
  await page.waitForTimeout(200);
  const resumed = await page.evaluate(() => Racer.harness.state.simTime);
  assert.ok(resumed > pausedStill.time + 0.05, 'simulation should resume');

  await page.$eval('#selGrip', (node) => {
    node.value = '0.8';
    node.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const grip = await page.evaluate(() => ({
    config: Racer.config.car.surfaceGrip,
    race: Racer.race.grip,
    label: document.getElementById('gripValue').textContent
  }));
  assert.equal(grip.config, 0.8);
  assert.equal(grip.race, 0.8);
  assert.equal(grip.label, '0.80');

  await page.click('#btnRaceView');
  let view = await page.evaluate(() => ({
    mode: Racer.harness.state.cameraMode,
    zoom: Racer.harness.state.cameraZoom,
    label: document.getElementById('btnRaceView').textContent
  }));
  assert.equal(view.mode, 'follow');
  assert.equal(view.zoom, 2);
  assert.equal(view.label, 'Follow 2\u00d7');

  await page.click('#btnRaceView');
  view = await page.evaluate(() => ({
    zoom: Racer.harness.state.cameraZoom,
    label: document.getElementById('btnRaceView').textContent
  }));
  assert.equal(view.zoom, 3);
  assert.equal(view.label, 'Follow 3\u00d7');

  await page.click('#btnRaceView');
  view = await page.evaluate(() => ({
    mode: Racer.harness.state.cameraMode,
    label: document.getElementById('btnRaceView').textContent
  }));
  assert.equal(view.mode, 'fit');
  assert.equal(view.label, 'Fit');

  await page.mouse.click(640, 200);
  view = await page.evaluate(() => ({
    mode: Racer.harness.state.cameraMode,
    zoom: Racer.harness.state.cameraZoom,
    label: document.getElementById('btnRaceView').textContent
  }));
  assert.equal(view.mode, 'follow');
  assert.equal(view.zoom, 3);
  assert.equal(view.label, 'Follow 3\u00d7');

  await page.mouse.click(640, 200);
  view = await page.evaluate(() => Racer.harness.state.cameraMode);
  assert.equal(view, 'fit');

  await page.click('#btnRaceView');
  view = await page.evaluate(() => ({
    mode: Racer.harness.state.cameraMode,
    zoom: Racer.harness.state.cameraZoom,
    label: document.getElementById('btnRaceView').textContent
  }));
  assert.equal(view.mode, 'follow');
  assert.equal(view.zoom, 1);
  assert.equal(view.label, 'Follow');

  await page.dispatchEvent('#stage', 'wheel', { deltaY: -300, deltaMode: 0 });
  view = await page.evaluate(() => ({
    zoom: Racer.harness.state.cameraZoom,
    label: document.getElementById('btnRaceView').textContent
  }));
  assert.ok(view.zoom > 1 && view.zoom < 4, `race wheel zoom ${view.zoom}`);
  assert.notEqual(view.label, 'Follow');

  await page.keyboard.press('KeyR');
  await page.waitForTimeout(80);
  view = await page.evaluate(() => ({
    zoom: Racer.harness.state.cameraZoom,
    label: document.getElementById('btnRaceView').textContent
  }));
  assert.equal(view.zoom, 1);
  assert.equal(view.label, 'Follow');

  await page.screenshot({ path: path.join(ARTIFACTS, 'e2e-race-desktop.png') });
  assert.deepEqual(failures, []);
  assert.deepEqual(errors, []);
  await page.close();
});

test('free-drive race page supports touch controls on mobile', { timeout: 120000 }, async () => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.stack || error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto(`${baseUrl}/dist/human.html?track=circuit`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.Racer && window.Racer.ready);

  const layout = await page.evaluate(() => {
    const rect = (id) => {
      const box = document.getElementById(id).getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height, bottom: box.bottom, right: box.right };
    };
    const button = (id) => {
      const box = document.getElementById(id).getBoundingClientRect();
      return { width: box.width, height: box.height };
    };
    return {
      hud: rect('hud'),
      stage: rect('stage'),
      controls: rect('controls'),
      grip: rect('selGrip'),
      view: rect('btnRaceView'),
      touchDisplay: getComputedStyle(document.querySelector('.touch-controls')).display,
      buttons: ['btnLeft', 'btnRight', 'btnBrake', 'btnGas'].map(button),
      viewport: { width: window.innerWidth, height: window.innerHeight }
    };
  });
  assert.notEqual(layout.touchDisplay, 'none');
  assert.ok(layout.grip.width >= 40, `grip slider width ${layout.grip.width}`);
  assert.ok(layout.grip.right <= layout.viewport.width + 1, 'grip control should fit on screen');
  assert.ok(layout.view.width >= 44 && layout.view.height >= 44, 'view button target too small');
  assert.ok(layout.view.right <= layout.viewport.width + 1, 'view button should fit on screen');
  assert.ok(layout.stage.y >= layout.hud.bottom - 1, 'stage should start below the HUD');
  assert.ok(layout.stage.bottom <= layout.controls.y + 1, 'stage should end above the controls');
  assert.ok(layout.stage.height > 300, `stage height ${layout.stage.height}`);
  assert.ok(layout.controls.bottom <= layout.viewport.height + 1);
  for (const size of layout.buttons) {
    assert.ok(size.width >= 44 && size.height >= 44, `touch target ${size.width}x${size.height}`);
  }

  await page.dispatchEvent('#btnGas', 'pointerdown', {
    pointerId: 11,
    pointerType: 'touch',
    isPrimary: true,
    buttons: 1
  });
  await page.dispatchEvent('#btnRight', 'pointerdown', {
    pointerId: 12,
    pointerType: 'touch',
    isPrimary: true,
    buttons: 1
  });
  await page.waitForTimeout(550);
  const driving = await page.evaluate(() => {
    const car = Racer.harness.state.cars[0];
    return { speed: car.speed, steer: car.steer, alive: car.alive, held: Racer.race.held };
  });
  assert.equal(driving.held.gas, true);
  assert.equal(driving.held.right, true);
  assert.ok(driving.speed > 20, `speed ${driving.speed}`);
  assert.ok(driving.steer > 0.1, `steer ${driving.steer}`);
  assert.equal(driving.alive, true);

  await page.dispatchEvent('#btnGas', 'pointerup', {
    pointerId: 11,
    pointerType: 'touch',
    isPrimary: true,
    buttons: 0
  });
  await page.dispatchEvent('#btnRight', 'pointerup', {
    pointerId: 12,
    pointerType: 'touch',
    isPrimary: true,
    buttons: 0
  });
  await page.waitForTimeout(100);
  const released = await page.evaluate(() => ({
    held: Racer.race.held,
    active: document.querySelectorAll('.touch-btn.active').length
  }));
  assert.deepEqual(released.held, { left: false, right: false, gas: false, brake: false });
  assert.equal(released.active, 0);

  await page.tap('#btnRaceRestart');
  await page.waitForTimeout(80);
  const restarted = await page.evaluate(() => {
    const car = Racer.harness.state.cars[0];
    return { speed: car.speed, x: car.x, startX: Racer.track.startX };
  });
  assert.equal(restarted.speed, 0);
  assert.ok(Math.abs(restarted.x - restarted.startX) < 5);

  await page.tap('#btnRaceView');
  let view = await page.evaluate(() => ({
    mode: Racer.harness.state.cameraMode,
    zoom: Racer.harness.state.cameraZoom,
    label: document.getElementById('btnRaceView').textContent
  }));
  assert.equal(view.mode, 'follow');
  assert.equal(view.zoom, 2);
  assert.equal(view.label, '2\u00d7');

  await page.dispatchEvent('#stage', 'pointerdown', {
    pointerId: 31,
    pointerType: 'touch',
    isPrimary: true,
    clientX: 120,
    clientY: 300,
    buttons: 1
  });
  await page.dispatchEvent('#stage', 'pointerdown', {
    pointerId: 32,
    pointerType: 'touch',
    isPrimary: true,
    clientX: 240,
    clientY: 300,
    buttons: 1
  });
  await page.dispatchEvent('#stage', 'pointermove', {
    pointerId: 31,
    pointerType: 'touch',
    isPrimary: true,
    clientX: 80,
    clientY: 300,
    buttons: 1
  });
  await page.dispatchEvent('#stage', 'pointerup', {
    pointerId: 31,
    pointerType: 'touch',
    isPrimary: true,
    clientX: 80,
    clientY: 300,
    buttons: 0
  });
  await page.dispatchEvent('#stage', 'pointerup', {
    pointerId: 32,
    pointerType: 'touch',
    isPrimary: true,
    clientX: 240,
    clientY: 300,
    buttons: 0
  });
  const pinched = await page.evaluate(() => ({
    mode: Racer.harness.state.cameraMode,
    zoom: Racer.harness.state.cameraZoom
  }));
  assert.equal(pinched.mode, 'follow');
  assert.ok(pinched.zoom > 2.2, `pinch should zoom in, zoom=${pinched.zoom}`);

  await page.dispatchEvent('#stage', 'pointerdown', {
    pointerId: 41,
    pointerType: 'touch',
    isPrimary: true,
    clientX: 195,
    clientY: 300,
    buttons: 1
  });
  await page.dispatchEvent('#stage', 'pointerup', {
    pointerId: 41,
    pointerType: 'touch',
    isPrimary: true,
    clientX: 195,
    clientY: 300,
    buttons: 0
  });
  const tapped = await page.evaluate(() => ({
    mode: Racer.harness.state.cameraMode,
    zoom: Racer.harness.state.cameraZoom,
    label: document.getElementById('btnRaceView').textContent
  }));
  assert.equal(tapped.mode, 'fit');
  assert.equal(tapped.label, 'Fit');
  assert.equal(tapped.zoom, pinched.zoom);

  await page.dispatchEvent('#stage', 'pointerdown', {
    pointerId: 42,
    pointerType: 'touch',
    isPrimary: true,
    clientX: 195,
    clientY: 300,
    buttons: 1
  });
  await page.dispatchEvent('#stage', 'pointerup', {
    pointerId: 42,
    pointerType: 'touch',
    isPrimary: true,
    clientX: 195,
    clientY: 300,
    buttons: 0
  });
  const tappedBack = await page.evaluate(() => ({
    mode: Racer.harness.state.cameraMode,
    zoom: Racer.harness.state.cameraZoom
  }));
  assert.equal(tappedBack.mode, 'follow');
  assert.equal(tappedBack.zoom, pinched.zoom);

  await page.screenshot({ path: path.join(ARTIFACTS, 'e2e-race-mobile.png') });
  assert.deepEqual(errors, []);
  await context.close();
});
