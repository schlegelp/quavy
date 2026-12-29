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
/** alphaTab starts its workers from its own script, so it stays separate. */
const alphaTabGlobal = {
    name: 'alphatab-global',
    setup(b) {
        b.onResolve({ filter: /^@coderline\/alphatab$/ }, () => ({ path: 'alphatab', namespace: 'global' }));
        b.onLoad({ filter: /.*/, namespace: 'global' }, () => ({ contents: 'module.exports = globalThis.alphaTab' }));
    }
};
const main = await build({ ...options, entryPoints: [join(here, 'src/main.ts')], plugins: [alphaTabGlobal] });
const clefs = await build({ ...options, entryPoints: [join(here, 'src/clef-drawing.ts')], plugins: [alphaTabGlobal] });

// The app hands over the page as one text. A single letter that is not in ASCII would double its size in memory, and take longer.
const isOther = /[^\x00-\x7f]/g;
const inline = script =>
    script
        .replace(/<\/script/gi, '<\\/script')
        .replace(/<!--/g, '<\\!--')
        .replace(isOther, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
const base64 = async path => (await readFile(path)).toString('base64');
const parts = {
    STYLE: await readFile(join(here, 'src/style.css'), 'utf8'),
    ALPHATAB: inline(`${await readFile(join(alphaTab, 'alphaTab.min.js'), 'utf8')}\n${clefs.outputFiles[0].text}`),
    ...Object.fromEntries(await Promise.all(['piano', 'nylon', 'steel', 'ukulele'].map(async name => [name.toUpperCase(), await base64(join(here, `sounds/${name}.sf3`))]))),
    SOUNDFONT: await base64(join(alphaTab, 'soundfont/sonivox.sf3')),
    FONT: await base64(join(alphaTab, 'font/Bravura.woff2')),
    FOLLOWER: inline(follower.outputFiles[0].text),
    MAIN: inline(main.outputFiles[0].text)
};
let html = (await readFile(join(here, 'src/index.html'), 'utf8')).replace(/[^\x00-\x7f]/gu, c => `&#${c.codePointAt(0)};`);
for (const [name, text] of Object.entries(parts)) html = html.replace(`/*${name}*/`, () => text);

if (isOther.test(html)) throw new Error('The page may only contain ASCII letters.');

const target = join(here, '../app/assets/score-view.html');
await mkdir(dirname(target), { recursive: true });
await writeFile(target, html);
console.log(`Wrote app/assets/score-view.html (${(html.length / 1e6).toFixed(1)} MB)`);
