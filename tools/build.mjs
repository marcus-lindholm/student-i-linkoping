// Bundles the game and inlines it with the map data into one double-clickable index.html
import { build } from 'esbuild'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), rd = f => fs.readFileSync(root + f, 'utf8');
await build({ entryPoints: [root + 'src/main.js'], bundle: true, format: 'iife', target: 'es2022', minify: true, outfile: root + 'dist/game.js', logLevel: 'info' });
const inl = f => '<script>' + rd(f).replace(/<\/script/gi, '<\\/script') + '</script>'; let html = rd('dev.html');
for (const f of ['dist/map-data.js', 'dist/c30-data.js', 'dist/game.js']) { const tag = `<script src="${f}"></script>`; if (!html.includes(tag)) throw new Error('dev.html no longer loads ' + f); html = html.replace(tag, () => inl(f)); }
fs.writeFileSync(root + 'index.html', html); console.log('index.html', (html.length / 1e6).toFixed(1) + ' MB, self-contained');
