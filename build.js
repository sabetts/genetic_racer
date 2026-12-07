'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');
const dev = process.argv.includes('--dev');

const scriptFiles = fs
  .readdirSync(SRC)
  .filter((name) => name.endsWith('.js'))
  .sort();

if (scriptFiles.length === 0) {
  console.error('No source scripts found in src/');
  process.exit(1);
}

const template = fs.readFileSync(path.join(SRC, 'index.template.html'), 'utf8');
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
  scriptTags = scriptFiles
    .map((name) => {
      const code = fs.readFileSync(path.join(SRC, name), 'utf8');
      return `<script>\n/* ---- ${name} ---- */\n${code.trim()}\n</script>`;
    })
    .join('\n');
}

const html = template
  .replace('<!--STYLE-->', styleTag)
  .replace('<!--SCRIPTS-->', scriptTags);

fs.mkdirSync(DIST, { recursive: true });
const outFile = path.join(DIST, dev ? 'dev.html' : 'racer.html');
fs.writeFileSync(outFile, html);

const bytes = Buffer.byteLength(html);
console.log(
  `Built ${path.relative(ROOT, outFile)} (${scriptFiles.length} scripts, ${(bytes / 1024).toFixed(1)} KiB)`
);
