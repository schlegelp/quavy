// Packs the score view, music font and sounds into one HTML file, so that the
// app can show it without a network connection or a local web server.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const alphaTab = dirname(createRequire(import.meta.url).resolve('@coderline/alphatab'));

const options = { bundle: true, minify: true, write: false, format: 'iife', target: ['chrome100', 'safari16.4'] };
// Listening runs in a worker, which needs a script of its own.
const follower = await build({ ...options, entryPoints: [join(here, 'src/follow-worker.ts')] });
const main = await build({
    ...options,
    entryPoints: [join(here, 'src/main.ts')],
    plugins: [
        {
            // alphaTab starts its workers from its own script, so it stays separate.
            name: 'alphatab-global',
            setup(b) {
                b.onResolve({ filter: /^@coderline\/alphatab$/ }, () => ({ path: 'alphatab', namespace: 'global' }));
                b.onLoad({ filter: /.*/, namespace: 'global' }, () => ({ contents: 'module.exports = window.alphaTab' }));
            }
        }
    ]
});

const inline = script => script.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const base64 = async path => (await readFile(join(alphaTab, path))).toString('base64');
const parts = {
    STYLE: await readFile(join(here, 'src/style.css'), 'utf8'),
    ALPHATAB: inline(await readFile(join(alphaTab, 'alphaTab.min.js'), 'utf8')),
    SOUNDFONT: await base64('soundfont/sonivox.sf3'),
    FONT: await base64('font/Bravura.woff2'),
    FOLLOWER: inline(follower.outputFiles[0].text),
    MAIN: inline(main.outputFiles[0].text)
};
let html = await readFile(join(here, 'src/index.html'), 'utf8');
for (const [name, text] of Object.entries(parts)) html = html.replace(`/*${name}*/`, () => text);

const target = join(here, '../app/assets/score-view.html');
await mkdir(dirname(target), { recursive: true });
await writeFile(target, html);
console.log(`Wrote app/assets/score-view.html (${(html.length / 1e6).toFixed(1)} MB)`);
