import * as alphaTab from '@coderline/alphatab';
import { readMusicXml } from './load';
import { Timeline } from './timeline';
import { unfold } from './unfold';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = $('stage');
const scoreEl = $('score');
const cursor = $('cursor');
const message = $('message');
const controls = $('bar');
const progress = $('progress').firstElementChild as HTMLElement;
const playButton = $<HTMLButtonElement>('play');
const pieceSelect = $<HTMLSelectElement>('piece');
const layoutSelect = $<HTMLSelectElement>('layout');
const fileInput = $<HTMLInputElement>('file');

const pieces: [string, string][] = [
    ['minuet', 'Minuet in G (easy, repeats)'],
    ['gymnopedie', 'Gymnopédie No. 1 (slow)'],
    ['moonlight', 'Moonlight, 1st mvt (dense)'],
    ['maple-leaf', 'Maple Leaf Rag (fast, hard)']
];
pieceSelect.append(...pieces.map(([id, name]) => new Option(name, id)), new Option('Open a file…', 'file'));

/** The marker sits this far across the screen in ribbon layout. */
const MARKER = 1 / 3;

const state = {
    layout: 'ribbon' as 'ribbon' | 'lines',
    /** Note size chosen by the user. Narrow portrait screens start smaller. */
    zoom: { ribbon: 1, lines: 0.8 },
    speed: 1,
    baseTempo: 120,
    timeline: null as Timeline | null,
    /** Extra shrinking when a line would not fit on the screen. */
    fit: 1,
    barTicks: 3840,
    /** How many lines are on screen at once in lines layout. */
    slots: 2
};

const settings = new alphaTab.Settings();
settings.core.enableLazyLoading = false;
settings.core.engine = 'svg';
settings.core.fontDirectory = '/font/';
settings.display.staveProfile = alphaTab.StaveProfile.Score;
settings.display.padding = [12, 8];
// Piano music often has two voices per staff. Draw both in black, not one in grey.
settings.display.resources.secondaryGlyphColor = settings.display.resources.mainGlyphColor;
settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;
settings.player.soundFont = '/soundfont/sonivox.sf3';
settings.player.enableCursor = false;
settings.player.enableUserInteraction = false;
settings.player.scrollMode = alphaTab.ScrollMode.Off;
if (!window.isSecureContext) settings.player.outputMode = alphaTab.PlayerOutputMode.WebAudioScriptProcessor;
for (const element of ['ScoreTitle', 'ScoreSubTitle', 'ScoreArtist', 'ScoreAlbum', 'ScoreWords', 'ScoreMusic', 'ScoreWordsAndMusic', 'ScoreCopyright', 'TrackNames'] as const) {
    settings.notation.elements.set(alphaTab.NotationElement[element], false);
}

// ---------------------------------------------------------------- Clock

// The player reports its position only a few times per second. In between we
// work it out from the tempo, and we ease out small differences.
const clock = { tick: 0, at: 0, perMs: 0, running: false, shown: 0 };

function currentTick(now: number): number {
    const target = clock.running ? clock.tick + (now - clock.at) * clock.perMs : clock.tick;
    const difference = target - clock.shown;
    // Large differences are real jumps (restart, new piece); small ones are drift.
    if (!clock.running || Math.abs(difference) > 960) clock.shown = target;
    else {
        const step = Math.min(50, now - lastFrame) * clock.perMs;
        clock.shown += Math.max(0, step + (difference - step) * 0.1);
    }
    return clock.shown;
}

// ---------------------------------------------------------------- Drawing

let lastFrame = 0;
let api: alphaTab.AlphaTabApi;
/** The drawn pieces of the score, with their place in the full drawing. */
let tiles: { el: HTMLElement; x: number; y: number; w: number; h: number; line: number }[] = [];

function readTiles() {
    const surface = scoreEl.querySelector<HTMLElement>('.at-surface');
    const timeline = state.timeline!;
    tiles = [...(surface?.children ?? [])]
        .filter((el): el is HTMLElement => el instanceof HTMLElement && el.style.position === 'absolute')
        .map(el => {
            const [x, y, w, h] = [el.style.left, el.style.top, el.style.width, el.style.height].map(parseFloat);
            const middle = y + h / 2;
            const line = timeline.lines.findIndex(l => middle >= l.top - 1 && middle <= l.top + l.height + 1);
            return { el, x, y, w, h, line };
        });
}

function drawFrame(now: number) {
    requestAnimationFrame(drawFrame);
    const timeline = state.timeline;
    if (timeline) {
        const tick = currentTick(now);
        if (state.layout === 'ribbon') drawRibbon(timeline, tick);
        else drawLines(timeline, tick);
        progress.style.transform = `scaleX(${Math.min(1, tick / timeline.endTick)})`;
    }
    lastFrame = now;
}

function drawRibbon(timeline: Timeline, tick: number) {
    const line = timeline.lines[0];
    if (!line) return;
    const width = stage.clientWidth;
    // While paused, move up so that the controls cover as little as possible.
    const top = Math.max(0, (stage.clientHeight - controls.offsetHeight - line.height) / 2) - line.top;
    const offset = width * MARKER - timeline.smoothX(tick, state.barTicks / 2);
    scoreEl.style.transform = `translate3d(${offset}px, ${top}px, 0)`;
    placeCursor(offset + timeline.at(tick).x, top + line.top, line.height);
    // Hide what is far off screen: very wide drawings are slow on phones.
    for (const tile of tiles) {
        const visible = tile.x + offset < width * 2 && tile.x + tile.w + offset > -width;
        setStyle(tile.el, 'display', visible ? '' : 'none');
        setStyle(tile.el, 'transform', '');
        setStyle(tile.el, 'opacity', '');
    }
}

function drawLines(timeline: Timeline, tick: number) {
    const position = timeline.at(tick);
    const slot = stage.clientHeight / state.slots;
    // Each line keeps its place until it has been played, then the next unseen
    // line replaces it. Nothing moves while you read it.
    const topOf = (line: number) => (line % state.slots) * slot + (slot - timeline.lines[line].height) / 2;
    scoreEl.style.transform = '';
    for (const tile of tiles) {
        const visible = tile.line >= position.line && tile.line < position.line + state.slots;
        setStyle(tile.el, 'display', visible ? '' : 'none');
        if (!visible) continue;
        // Use a transform: alphaTab owns "top", and we read it again after redraws.
        const shift = topOf(tile.line) - timeline.lines[tile.line].top;
        setStyle(tile.el, 'transform', `translateY(${shift}px)`);
        setStyle(tile.el, 'opacity', tile.line === position.line ? '1' : '0.6');
    }
    placeCursor(position.x, topOf(position.line), timeline.lines[position.line].height);
}

function placeCursor(x: number, y: number, height: number) {
    cursor.style.transform = `translate3d(${x - 1.5}px, ${y}px, 0)`;
    setStyle(cursor, 'height', `${height}px`);
}

function setStyle(el: HTMLElement, name: 'display' | 'transform' | 'opacity' | 'height', value: string) {
    if (el.style[name] !== value) el.style[name] = value;
}

// ---------------------------------------------------------------- Layout

function chosenLayout() {
    if (layoutSelect.value !== 'auto') return layoutSelect.value as 'ribbon' | 'lines';
    return window.innerWidth > window.innerHeight ? 'ribbon' : 'lines';
}

function applyDisplaySettings() {
    state.layout = chosenLayout();
    settings.display.layoutMode = state.layout === 'ribbon' ? alphaTab.LayoutMode.Horizontal : alphaTab.LayoutMode.Page;
    settings.display.scale = state.zoom[state.layout] * state.fit;
    scoreEl.className = state.layout;
    scoreEl.style.width = `${stage.clientWidth}px`;
}

function redraw() {
    if (!api.score) return;
    state.fit = 1;
    state.timeline = null;
    applyDisplaySettings();
    api.updateSettings();
    api.render();
}

function afterRender() {
    const bounds = api.boundsLookup;
    if (!bounds || !api.score) return;
    const last = api.score.masterBars.at(-1)!;
    const timeline = new Timeline(bounds, last.start + last.calculateDuration());
    const tallest = Math.max(...timeline.lines.map(l => l.height));
    const room = stage.clientHeight / (state.layout === 'ribbon' ? 1 : 2);
    if (tallest > room && state.fit === 1) {
        // Too tall for this screen, so draw once more at a size that fits.
        state.fit = Math.max(0.4, (room / tallest) * 0.98);
        applyDisplaySettings();
        api.updateSettings();
        api.render();
        return;
    }
    state.slots = Math.max(2, Math.min(4, Math.floor(stage.clientHeight / tallest)));
    state.timeline = timeline;
    readTiles();
    cursor.hidden = false;
    message.textContent = '';
    showNumbers();
}

function showNumbers() {
    $('tempo').textContent = `♩=${Math.round(state.baseTempo * state.speed)}`;
    $('size').textContent = `${Math.round(state.zoom[state.layout] * state.fit * 100)}%`;
}

// ---------------------------------------------------------------- Loading

function openScore(data: Uint8Array) {
    try {
        api.stop();
        const { xml } = unfold(readMusicXml(data));
        const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(xml), settings);
        const bar = score.masterBars[Math.min(1, score.masterBars.length - 1)];
        state.barTicks = bar.calculateDuration();
        state.baseTempo = score.tempo;
        state.timeline = null;
        state.fit = 1;
        state.speed = 1;
        api.playbackSpeed = 1;
        Object.assign(clock, { tick: 0, shown: 0, running: false });
        applyDisplaySettings();
        api.updateSettings();
        // Show every part: piano files sometimes store the hands as two parts.
        api.renderScore(score, score.tracks.map(t => t.index));
    } catch (error) {
        state.timeline = null;
        message.textContent = `Could not open this score. ${error instanceof Error ? error.message : error}`;
    }
}

let latestRequest = 0;

async function openPiece(id: string) {
    const request = ++latestRequest;
    message.textContent = 'Loading…';
    const response = await fetch(`/scores/${id}.mxl`);
    const data = new Uint8Array(await response.arrayBuffer());
    // Another piece was chosen while this one was loading.
    if (request !== latestRequest) return;
    // The development server answers missing files with a web page.
    if (!response.ok || data[0] !== 0x50) {
        message.textContent = 'Sample scores are missing. Run "npm run scores" on the computer, then reload.';
        return;
    }
    openScore(data);
}

// ---------------------------------------------------------------- Player

let wakeLock: WakeLockSentinel | null = null;
async function keepScreenOn(on: boolean) {
    try {
        if (on && !wakeLock) wakeLock = (await navigator.wakeLock?.request('screen')) ?? null;
        else if (!on) {
            await wakeLock?.release();
            wakeLock = null;
        }
    } catch {
        // Not available, e.g. in battery saving mode. Playing still works.
    }
}

function applySound() {
    if (!api.score) return;
    api.changeTrackVolume(api.score.tracks, $<HTMLInputElement>('sound').checked ? 1 : 0);
    api.metronomeVolume = $<HTMLInputElement>('metronome').checked ? 1 : 0;
    api.countInVolume = $<HTMLInputElement>('countin').checked ? 1 : 0;
}

function playPause() {
    if (!api.isReadyForPlayback || !state.timeline) return;
    if (clock.tick >= state.timeline.endTick - 1) api.tickPosition = 0;
    applySound();
    api.playPause();
}

api = new alphaTab.AlphaTabApi(scoreEl, settings);
api.postRenderFinished.on(afterRender);
api.error.on(error => {
    message.textContent = `Something went wrong: ${error.message}`;
});
api.playerReady.on(() => {
    playButton.disabled = false;
    applySound();
});
api.playerPositionChanged.on(e => {
    clock.tick = e.currentTick;
    clock.at = performance.now();
    clock.perMs = (e.modifiedTempo * 960) / 60000;
});
api.playerStateChanged.on(e => {
    const playing = e.state === alphaTab.synth.PlayerState.Playing;
    document.body.classList.toggle('playing', playing);
    void keepScreenOn(playing);
    if (!playing) clock.running = false;
});
// During the count-in the player runs but the position stands still, so the
// clock starts on the first position after it.
api.playerPositionChanged.on(e => {
    clock.running = api.playerState === alphaTab.synth.PlayerState.Playing && !e.isSeek && e.currentTick > 0;
});

stage.addEventListener('click', playPause);
playButton.addEventListener('click', playPause);
$('restart').addEventListener('click', () => {
    api.stop();
    Object.assign(clock, { tick: 0, running: false });
});

const changeSpeed = (by: number) => {
    const tempo = Math.max(20, Math.min(state.baseTempo * 2, Math.round(state.baseTempo * state.speed) + by));
    state.speed = tempo / state.baseTempo;
    api.playbackSpeed = state.speed;
    showNumbers();
};
$('slower').addEventListener('click', () => changeSpeed(-4));
$('faster').addEventListener('click', () => changeSpeed(4));

const changeZoom = (by: number) => {
    // Start from what is on screen, which may already have been shrunk to fit.
    state.zoom[state.layout] = Math.max(0.4, Math.min(2.5, state.zoom[state.layout] * state.fit + by));
    redraw();
};
$('smaller').addEventListener('click', () => changeZoom(-0.1));
$('larger').addEventListener('click', () => changeZoom(0.1));

for (const id of ['sound', 'metronome', 'countin']) $(id).addEventListener('change', applySound);
layoutSelect.addEventListener('change', redraw);

/** Shows the name of an opened file in the list, just above "Open a file…". */
function showFileName(name: string) {
    let option = pieceSelect.querySelector<HTMLOptionElement>('option[value="own"]');
    if (!option) {
        option = new Option('', 'own');
        pieceSelect.add(option, pieceSelect.options.length - 1);
    }
    option.textContent = name;
    pieceSelect.value = lastPiece = 'own';
}

let ownFile: Uint8Array | null = null;
let lastPiece = pieces[0][0];
pieceSelect.addEventListener('change', () => {
    if (pieceSelect.value === 'file') {
        pieceSelect.value = lastPiece;
        fileInput.click();
        return;
    }
    lastPiece = pieceSelect.value;
    if (lastPiece === 'own' && ownFile) {
        latestRequest++;
        openScore(ownFile);
    } else void openPiece(lastPiece);
});
fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    latestRequest++;
    ownFile = new Uint8Array(await file.arrayBuffer());
    showFileName(file.name);
    openScore(ownFile);
});

// Phone browsers change the height a little as their own bars come and go, so
// only a new width or a real rotation needs a redraw.
let size = `${window.innerWidth}x${window.innerWidth > window.innerHeight}`;
let resizeTimer = 0;
window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
        const now = `${window.innerWidth}x${window.innerWidth > window.innerHeight}`;
        if (now !== size) {
            size = now;
            redraw();
        }
    }, 200);
});
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && clock.running) {
        wakeLock = null;
        void keepScreenOn(true);
    }
});

requestAnimationFrame(drawFrame);
void openPiece(lastPiece);

// For automated checks.
Object.assign(window, { clefcatch: { api, state, clock } });
