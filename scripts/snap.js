'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const { startServer } = require('./serve');

function parseArgs(argv) {
  const args = {
    gens: 12,
    seed: 20261207,
    out: path.join(__dirname, '..', 'artifacts'),
    track: 'circuit',
    camera: '',
    allTracks: false
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--gens') args.gens = Number(argv[++i]);
    else if (arg === '--seed') args.seed = Number(argv[++i]);
    else if (arg === '--out') args.out = path.resolve(argv[++i]);
    else if (arg === '--track') args.track = argv[++i];
    else if (arg === '--camera') args.camera = argv[++i];
    else if (arg === '--all-tracks') args.allTracks = true;
  }
  return args;
}

function query(params) {
  return Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(args.out, { recursive: true });
  execFileSync(process.execPath, [path.join(__dirname, '..', 'build.js'), '--dev'], { stdio: 'inherit' });

  const { server, url } = await startServer({ port: 0 });
  const browser = await chromium.launch();
  const errors = [];
  const results = [];

  try {
    const probe = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await probe.goto(`${url}/dist/dev.html?mode=headless`, { waitUntil: 'load' });
    await probe.waitForFunction(() => window.Racer && window.Racer.ready);
    const trackIds = await probe.evaluate(() => Racer.trackDefs.map((def) => def.id));
    await probe.close();

    const selected = args.allTracks ? trackIds : [args.track];

    for (const trackId of selected) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      page.on('pageerror', (error) => errors.push(`${trackId}: ${error.message}`));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(`${trackId}: ${message.text()}`);
      });

      const pageUrl = `${url}/dist/dev.html?${query({
        mode: 'headless',
        ui: '1',
        brain: '0',
        track: trackId,
        camera: args.camera
      })}`;
      await page.goto(pageUrl, { waitUntil: 'load' });
      await page.waitForFunction(() => window.Racer && window.Racer.ready);

      const trained = await page.evaluate(
        ({ gens, seed }) => {
          const harness = Racer.harness;
          harness.resetEvolution(seed);
          const started = performance.now();
          const runs = harness.runGenerations(gens);
          const stats = harness.getStats();
          return {
            ms: Math.round(performance.now() - started),
            name: harness.track.name,
            id: harness.track.id,
            baleCount: harness.track.baleCount,
            minWidth: Math.round(harness.track.minWidth),
            maxWidth: Math.round(harness.track.maxWidth),
            runs: runs.map((run) => ({
              generation: run.generation,
              bestFitness: Math.round(run.bestFitness),
              meanFitness: Math.round(run.meanFitness),
              laps: run.laps
            })),
            everBest: Math.round(stats.everBest),
            everBestGeneration: stats.everBestGeneration
          };
        },
        { gens: args.gens, seed: args.seed }
      );

      await page.evaluate(() => {
        const harness = Racer.harness;
        harness.startGeneration();
        harness.tick(120);
        Racer.refreshView();
      });

      const shots = [];
      let elapsed = 120;
      for (const step of [120, 360, 720]) {
        if (step > elapsed) {
          await page.evaluate((delta) => {
            Racer.harness.tick(delta);
            Racer.refreshView();
          }, step - elapsed);
          elapsed = step;
        }
        const file = path.join(
          args.out,
          `snap-${trackId}-${String(step / 60).padStart(2, '0')}s.png`
        );
        await page.screenshot({ path: file });
        shots.push(file);
      }

      await page.evaluate(() => {
        Racer.harness.setCameraMode('fit');
        Racer.refreshView();
      });
      const fitFile = path.join(args.out, `snap-${trackId}-fit.png`);
      await page.screenshot({ path: fitFile });
      shots.push(fitFile);
      await page.close();

      const brainPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      brainPage.on('pageerror', (error) => errors.push(`${trackId} brain: ${error.message}`));
      await brainPage.goto(
        `${url}/dist/dev.html?${query({ mode: 'headless', brain: '1', track: trackId })}`,
        { waitUntil: 'load' }
      );
      await brainPage.waitForFunction(() => window.Racer && window.Racer.ready);
      await brainPage.evaluate(({ seed }) => {
        const harness = Racer.harness;
        harness.resetEvolution(seed);
        harness.startGeneration();
        harness.tick(420);
        Racer.refreshView();
      }, { seed: args.seed });
      const brainFile = path.join(args.out, `snap-${trackId}-brain.png`);
      await brainPage.locator('#brainPanel').screenshot({ path: brainFile });
      shots.push(brainFile);
      await brainPage.close();

      results.push({ trained, shots });
      console.log(`[snap] ${trained.name}: ${shots.length} images`);
    }

    console.log(
      JSON.stringify(
        {
          seed: args.seed,
          gens: args.gens,
          tracks: results.map((result) => result.trained.id),
          results,
          errors
        },
        null,
        2
      )
    );
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
