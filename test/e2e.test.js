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

test('page boots headless and renders the track', async () => {
  const { page, errors } = await openPage();
  const info = await page.evaluate(() => {
    const h = Racer.harness;
    const t = h.getTrackInfo();
    return {
      ready: Racer.ready,
      headlessClass: document.body.classList.contains('headless'),
      brainDisplay: getComputedStyle(document.getElementById('brainPanel')).display,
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


test('training improves the best distance and produces a best-only frame', { timeout: 180000 }, async () => {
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

  const bestOnly = await page.evaluate(() => {
    const h = Racer.harness;
    h.setOnlyBest(true);
    h.startGeneration();
    h.tick(300);
    h.render();
    return Racer.renderer.stats.carsDrawn;
  });
  assert.equal(bestOnly, 1);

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

  const pixels = await brainCanvasStats(page);
  assert.ok(pixels.colors > 20, `brain colors ${pixels.colors}`);
  assert.ok(pixels.alphaSamples > 100, `brain alpha samples ${pixels.alphaSamples}`);
  assert.ok(pixels.alphaFraction > 0.02);
  await page.locator('#brainPanel').screenshot({ path: path.join(ARTIFACTS, 'e2e-brain-panel.png') });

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
  const opened = await page.evaluate(() => ({
    display: getComputedStyle(document.getElementById('brainPanel')).display,
    active: document.getElementById('btnBrain').classList.contains('active')
  }));
  assert.equal(opened.display, 'block');
  assert.equal(opened.active, true);

  await page.click('#btnBrain');
  const closed = await page.evaluate(() => getComputedStyle(document.getElementById('brainPanel')).display);
  assert.equal(closed, 'none');

  await page.keyboard.press('n');
  const reopened = await page.evaluate(() => getComputedStyle(document.getElementById('brainPanel')).display);
  assert.equal(reopened, 'block');

  await page.keyboard.press('a');
  const autoOff = await page.evaluate(() => ({
    auto: Racer.brainView.auto,
    label: document.getElementById('btnBrainAuto').textContent
  }));
  assert.equal(autoOff.auto, false);
  assert.equal(autoOff.label, 'FIXED');
  await page.keyboard.press('a');
  const autoOn = await page.evaluate(() => Racer.brainView.auto);
  assert.equal(autoOn, true);
  assert.deepEqual(errors, []);
  await page.close();
});

test('single-file build loads from file:// with no external assets', { timeout: 120000 }, async () => {
  const fileUrl = pathToFileURL(path.join(__dirname, '..', 'dist', 'racer.html')).href + '?mode=headless&brain=1';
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