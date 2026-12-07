'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const { startServer } = require('./serve');

function parseArgs(argv) {
  const args = { gens: 12, seed: 20261207, out: path.join(__dirname, '..', 'artifacts') };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--gens') args.gens = Number(argv[++i]);
    else if (arg === '--seed') args.seed = Number(argv[++i]);
    else if (arg === '--out') args.out = path.resolve(argv[++i]);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(args.out, { recursive: true });
  execFileSync(process.execPath, [path.join(__dirname, '..', 'build.js'), '--dev'], { stdio: 'inherit' });

  const { server, url } = await startServer({ port: 0 });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  try {
    await page.goto(`${url}/dist/dev.html?mode=headless&brain=1`, { waitUntil: 'load' });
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
          runs: runs.map((run) => ({
            generation: run.generation,
            bestFitness: Math.round(run.bestFitness),
            meanFitness: Math.round(run.meanFitness),
            laps: run.laps,
            time: Number(run.time.toFixed(1))
          })),
          everBest: Math.round(stats.everBest),
          everBestGeneration: stats.everBestGeneration,
          genomeLength: stats.bestEverGenome ? stats.bestEverGenome.length : 0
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
    const checkpoints = [120, 360, 720, 1080];
    let elapsed = 120;
    for (const step of checkpoints) {
      if (step > elapsed) {
        await page.evaluate((delta) => {
          Racer.harness.tick(delta);
          Racer.refreshView();
        }, step - elapsed);
        elapsed = step;
      }
      const file = path.join(args.out, `snap-${String(step / 60).padStart(2, '0')}s.png`);
      await page.screenshot({ path: file });
      shots.push(file);
    }

    await page.evaluate(() => {
      Racer.harness.setOnlyBest(true);
      Racer.harness.startGeneration();
      Racer.harness.tick(600);
      Racer.refreshView();
    });
    const bestFile = path.join(args.out, 'snap-best.png');
    await page.screenshot({ path: bestFile });
    shots.push(bestFile);

    const brainFile = path.join(args.out, 'snap-brain.png');
    await page.locator('#brainPanel').screenshot({ path: brainFile });
    shots.push(brainFile);

    console.log(
      JSON.stringify(
        {
          seed: args.seed,
          gens: args.gens,
          trained,
          shots,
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
