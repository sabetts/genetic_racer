'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');
const dev = process.argv.includes('--dev');

const scriptFiles = fs
  .readdirSync(SRC)
  .filter((name) => /^\d\d-.*\.js$/.test(name))
  .sort();

if (scriptFiles.length === 0) {
  console.error('No source scripts found in src/');
  process.exit(1);
}

const raceScripts = [
  '00-config.js',
  '05-tracks.js',
  '10-math.js',
  '20-track.js',
  '30-nn.js',
  '40-car.js',
  '50-ga.js',
  '60-episode.js',
  '70-harness.js',
  '80-renderer.js',
  '85-camera-gestures.js',
  'race-ui.js'
];

function inlineScripts(files) {
  return files
    .map((name) => {
      const code = fs.readFileSync(path.join(SRC, name), 'utf8');
      return `<script>\n/* ---- ${name} ---- */\n${code.trim()}\n</script>`;
    })
    .join('\n');
}

function writeHtml(templateFile, styleTag, scriptTag, outFile, scriptCount) {
  const template = fs.readFileSync(path.join(SRC, templateFile), 'utf8');
  const html = template
    .replace('<!--STYLE-->', styleTag)
    .replace('<!--SCRIPTS-->', scriptTag);
  fs.mkdirSync(DIST, { recursive: true });
  fs.writeFileSync(outFile, html);
  const bytes = Buffer.byteLength(html);
  console.log(
    `Built ${path.relative(ROOT, outFile)} (${scriptCount} scripts, ${(bytes / 1024).toFixed(1)} KiB)`
  );
}

const css = fs.readFileSync(path.join(SRC, 'styles.css'), 'utf8');
let styleTag;
let scriptTags;

if (dev) {
  styleTag = '<link rel="stylesheet" href="../src/styles.css">';
  scriptTags = scriptFiles
    .map((name) => `<script src="../src/${name}"></script>`)
    .join('\n');
} else {
  styleTag = `<style>\n${css.trim()}\n</style>`;
  scriptTags = inlineScripts(scriptFiles);
}

writeHtml(
  'index.template.html',
  styleTag,
  scriptTags,
  path.join(DIST, dev ? 'dev.html' : 'index.html'),
  scriptFiles.length
);

const raceCss = fs.readFileSync(path.join(SRC, 'race.css'), 'utf8');
writeHtml(
  'race.template.html',
  `<style>\n${raceCss.trim()}\n</style>`,
  inlineScripts(raceScripts),
  path.join(DIST, 'human.html'),
  raceScripts.length
);
