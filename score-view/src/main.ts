import * as alphaTab from '@coderline/alphatab';
import { defaultSettings, type FromView, type PlaySettings, type ToView } from './messages';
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
const layoutSelect = $<HTMLSelectElement>('layout');
const seek = $<HTMLInputElement>('seek');
const loopButton = $<HTMLButtonElement>('loop');
const toggles = { sound: $<HTMLInputElement>('sound'), metronome: $<HTMLInputElement>('metronome'), countIn: $<HTMLInputElement>('countin') };

function send(message: FromView) {
    const app = (window as { ReactNativeWebView?: { postMessage(text: string): void } }).ReactNativeWebView;
    if (app) app.postMessage(JSON.stringify(message));
    else if (window.parent !== window) window.parent.postMessage(message, '*');
}

/** The marker sits this far across the screen in ribbon layout. */
const MARKER = 1 / 3;

const state = {
    layout: 'ribbon' as 'ribbon' | 'lines',
    settings: structuredClone(defaultSettings) as PlaySettings,
    /** Tempo in the file, in quarter notes per minute. */
    baseTempo: 120,
    /** Where each bar starts and ends, in ticks. */
    bars: [] as { start: number; end: number }[],
    /** Section to repeat, as bar numbers from 0. "to" is null while the user picks the end. */
    loop: null as { from: number; to: number | null } | null,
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
// Everything comes from this one page: the app has no web server to load from.
settings.core.scriptFile = URL.createObjectURL(new Blob([$('alphatab').textContent!], { type: 'text/javascript' }));
settings.core.smuflFontSources = new Map([
    [alphaTab.FontFileFormat.Woff2, `data:font/woff2;base64,${$('font').textContent}`]
]);
settings.display.staveProfile = alphaTab.StaveProfile.Score;
settings.display.padding = [12, 8];
// Piano music often has two voices per staff. Draw both in black, not one in grey.
settings.display.resources.secondaryGlyphColor = settings.display.resources.mainGlyphColor;
settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;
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
    if (state.settings.layout !== 'auto') return state.settings.layout;
    return window.innerWidth > window.innerHeight ? 'ribbon' : 'lines';
}

function applyDisplaySettings() {
    state.layout = chosenLayout();
    settings.display.layoutMode = state.layout === 'ribbon' ? alphaTab.LayoutMode.Horizontal : alphaTab.LayoutMode.Page;
    settings.display.scale = state.settings.zoom[state.layout] * state.fit;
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

const tempo = () => state.settings.tempo ?? Math.round(state.baseTempo);

function showNumbers() {
    $('tempo').textContent = `♩=${tempo()}`;
    $('size').textContent = `${Math.round(state.settings.zoom[state.layout] * state.fit * 100)}%`;
}

// ---------------------------------------------------------------- Loading

function openScore(source: string, playSettings: PlaySettings) {
    try {
        api.stop();
        const { xml } = unfold(source);
        const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(xml), settings);
        const bar = score.masterBars[Math.min(1, score.masterBars.length - 1)];
        state.barTicks = bar.calculateDuration();
        state.baseTempo = score.tempo;
        state.timeline = null;
        state.fit = 1;
        state.settings = playSettings;
        state.bars = score.masterBars.map(b => ({ start: b.start, end: b.start + b.calculateDuration() }));
        setLoop(null);
        seek.max = String(state.bars.length - 1);
        layoutSelect.value = playSettings.layout;
        for (const key of toggleNames) toggles[key].checked = playSettings[key];
        applyTempo();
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

// ---------------------------------------------------------------- Player

const toggleNames = ['sound', 'metronome', 'countIn'] as const;

function applySound() {
    if (!api.score) return;
    api.changeTrackVolume(api.score.tracks, state.settings.sound ? 1 : 0);
    api.metronomeVolume = state.settings.metronome ? 1 : 0;
    api.countInVolume = state.settings.countIn ? 1 : 0;
}

function playPause() {
    if (!api.isReadyForPlayback || !state.timeline) return;
    if (clock.tick >= state.timeline.endTick - 1) api.tickPosition = 0;
    applySound();
    api.playPause();
}

function applyTempo() {
    api.playbackSpeed = tempo() / state.baseTempo;
}

function barAt(tick: number) {
    // The player rounds its position, which may land just before the bar.
    return Math.max(0, state.bars.findLastIndex(b => b.start <= tick + 10));
}

/** Pressing the button marks the first bar, then the last bar, then clears both. */
function nextLoopStep() {
    const here = barAt(clock.tick);
    if (!state.loop) setLoop({ from: here, to: null });
    else if (state.loop.to === null) setLoop({ from: Math.min(state.loop.from, here), to: Math.max(state.loop.from, here) });
    else setLoop(null);
}

function setLoop(loop: typeof state.loop) {
    state.loop = loop;
    const complete = loop && loop.to !== null;
    api.playbackRange = complete ? { startTick: state.bars[loop.from].start, endTick: state.bars[loop.to!].end } : null;
    api.isLooping = !!complete;
    if (complete) api.tickPosition = state.bars[loop.from].start;
    loopButton.textContent = !loop ? 'Loop' : complete ? `Bars ${loop.from + 1}–${loop.to! + 1} ✕` : `From ${loop.from + 1} to…`;
    loopButton.classList.toggle('on', !!loop);
}

api = new alphaTab.AlphaTabApi(scoreEl, settings);
api.postRenderFinished.on(afterRender);
api.error.on(error => {
    message.textContent = `Something went wrong: ${error.message}`;
});
api.playerReady.on(() => {
    playButton.disabled = seek.disabled = loopButton.disabled = false;
    applySound();
});
api.playerPositionChanged.on(e => {
    clock.tick = e.currentTick;
    clock.at = performance.now();
    clock.perMs = (e.modifiedTempo * 960) / 60000;
    seek.value = String(barAt(e.currentTick));
});
api.playerStateChanged.on(e => {
    const playing = e.state === alphaTab.synth.PlayerState.Playing;
    document.body.classList.toggle('playing', playing);
    send({ type: 'playing', on: playing });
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

const remember = () => send({ type: 'settings', settings: state.settings });

const changeTempo = (by: number) => {
    state.settings.tempo = Math.max(20, Math.min(300, tempo() + by));
    applyTempo();
    showNumbers();
    remember();
};
$('slower').addEventListener('click', () => changeTempo(-4));
$('faster').addEventListener('click', () => changeTempo(4));

const changeZoom = (by: number) => {
    // Start from what is on screen, which may already have been shrunk to fit.
    state.settings.zoom[state.layout] = Math.max(0.4, Math.min(2.5, state.settings.zoom[state.layout] * state.fit + by));
    redraw();
    remember();
};
$('smaller').addEventListener('click', () => changeZoom(-0.1));
$('larger').addEventListener('click', () => changeZoom(0.1));

for (const key of toggleNames) {
    toggles[key].addEventListener('change', () => {
        state.settings[key] = toggles[key].checked;
        applySound();
        remember();
    });
}
layoutSelect.addEventListener('change', () => {
    state.settings.layout = layoutSelect.value as PlaySettings['layout'];
    redraw();
    remember();
});
$('close').addEventListener('click', () => send({ type: 'close' }));
loopButton.addEventListener('click', nextLoopStep);
seek.addEventListener('input', () => {
    const bar = state.bars[Number(seek.value)];
    if (bar) api.tickPosition = bar.start;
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
// iPhones otherwise mute web audio when the silent switch is on.
const audioSession = (navigator as { audioSession?: { type: string } }).audioSession;
if (audioSession) audioSession.type = 'playback';

function receive(message: ToView) {
    if (message?.type === 'open') openScore(message.xml, message.settings);
}
// The app calls receive() directly; a surrounding web page posts a message.
Object.assign(window, { receive, clefcatch: { api, state, clock } });
window.addEventListener('message', e => {
    if (e.source === window.parent && window.parent !== window) receive(e.data);
});

api.loadSoundFont(Uint8Array.from(atob($('soundfont').textContent!), c => c.charCodeAt(0)));
requestAnimationFrame(drawFrame);
send({ type: 'ready' });
