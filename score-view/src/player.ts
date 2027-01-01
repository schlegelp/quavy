import * as alphaTab from '@coderline/alphatab';
import { arrange } from './arrange';
import { ease } from './ease';
import { handName } from './check';
import { fromTicks, isPanelOpen, openPanel, type Place, showChordPanel, toTicks } from './chord-panel';
import { moveChord } from './chords';
import { createDrag, THRESHOLD, type Track } from './drag';
import { type Listener, listen } from './listener';
import { endOf, pieceOf, playedStaves, practiceOf } from './piece';
import type { Heard } from './follower';
import { applyLook, makeSettingsForAll, setStartTempo } from './alphatab';
import { $, audioSession, closest, send, sendFailure } from './page';
import { type Arrangement, defaultSettings, type Eased, type Hand, hasStrings, type Instrument, type LookState, type Marker, type PlaySettings, type StringInstrument, type Strings, type Strumming, type ToView } from './messages';
import { hasStrumming } from './musicxml';
import { timeOf } from './signs';
import { delayOf, makeSounds, volumeFor } from './sounds';
import { loadFor, setInstrument, setStringSound } from './strings';
import { changeTime, openStrummed, strumAgain } from './strum';
import { ballAt, hopHeight, landingsOf, Lights, momentsOf, pulsesOf, type Speed, speedsOf } from './markers';
import { type Point, Timeline } from './timeline';
import { unfold } from './unfold';

const stage = $('stage');
const scoreEl = $('score');
const heading = $('heading');
const cursor = $('cursor');
const ball = $('ball');
const message = $('message');
const controls = $('bar');
const progress = $('progress').firstElementChild as HTMLElement;
const playButton = $<HTMLButtonElement>('play');
const followButton = $<HTMLButtonElement>('follow');
const listening = $('listening');
const notice = $('notice');
const skipButton = $('skip');
const favouriteButton = $('favourite');
const seek = $<HTMLInputElement>('seek');
const loopButton = $<HTMLButtonElement>('loop');
const settingsButton = $('settings');
const grip = $('grip');
const toggles = { sound: $<HTMLInputElement>('sound'), metronome: $<HTMLInputElement>('metronome'), countIn: $<HTMLInputElement>('countin'), melody: $<HTMLInputElement>('melody') };

/** A row of buttons of which one is chosen. Returns a function that shows the choice. */
function makeChoice<T extends string>(id: string, onChange: (value: T) => void) {
    const options = [...$(id).querySelectorAll('button')];
    const show = (value: T) => {
        for (const option of options) option.ariaChecked = String(option.dataset.value === value);
    };
    for (const option of options) {
        option.role = 'radio';
        option.addEventListener('click', () => {
            const value = option.dataset.value as T;
            show(value);
            onChange(value);
        });
    }
    return show;
}

/** The marker sits this far across the screen in ribbon layout. */
const MARKER = 1 / 3;

const state = {
    /** How the score is drawn. Scrolling lines are drawn like others. */
    layout: 'ribbon' as 'ribbon' | 'lines',
    isScrolling: false,
    settings: structuredClone(defaultSettings) as PlaySettings,
    /** From the file or the printed page, or our own guess. In quarter notes per minute. */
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
    slots: 2,
    /** For each bar shown, its number in the file, counted from 0. Repeats are written out, so these differ. */
    order: [] as number[],
    /** For each bar of the file, its printed number. */
    numbers: [] as number[],
    /** For pieces with chords to strum. */
    strumming: null as Strumming | null,
    /** While the score follows the player's own playing, or waits for the right notes. The player may start from any of these places, in ticks. */
    listener: null as (Listener & { waits: boolean; places: number[] }) | null,
    /** While the user moves the score. "goesOn" if it was playing before, and "top" is the line at the top of the screen, which can be between two. */
    moved: null as { goesOn: boolean; top: number | null } | null,
    /** A line that belongs at the top of the screen, in lines layout. The places of all others are counted from it. */
    firstLine: 0,
    /** The same for scrolling lines, where it can be between two, and how far the page still has to glide there. Null if nothing has been drawn yet. */
    scrolled: null as { top: number; rest: number; isHeld: boolean } | null
};

const settings = makeSettingsForAll();
// The ball lands on the heads of the notes.
settings.core.includeNoteBounds = true;

// ---------------------------------------------------------------- Clock

// The player reports its position only a few times per second. In between we
// work it out from the tempo, and we ease out small differences.
const clock = { tick: 0, at: 0, perMs: 0, running: false, shown: 0 };

/** What the player has reported, but the user does not hear yet. "due" is when they do. */
let reports: { due: number; change: Partial<Pick<typeof clock, 'tick' | 'perMs'>> & { running: boolean } }[] = [];

function report(change: (typeof reports)[number]['change']) {
    const now = performance.now();
    // Nothing is drawn while the page is hidden, and they would pile up.
    takeReports(now);
    // Not before the last one, if the delay gets shorter.
    reports.push({ due: Math.max(now + delayOf(api), reports.at(-1)?.due ?? 0), change });
}

function takeReports(now: number) {
    while (reports.length && reports[0].due <= now) {
        const { due, change } = reports.shift()!;
        Object.assign(clock, { at: due }, change);
        if (change.tick !== undefined) showPlace(barAt(change.tick));
        // The music has stopped, and this is the place where.
        else if (isPanelOpen()) showChords();
    }
}

/** Waits at this time, whatever the player has reported before. */
function setClock(tick: number) {
    reports = [];
    Object.assign(clock, { tick, running: false });
}

function currentTick(now: number): number {
    const following = !!state.listener;
    // While following, results come about 30 times per second. Without them, wait.
    const since = following ? Math.min(300, now - clock.at) : now - clock.at;
    const target = clock.running ? clock.tick + since * clock.perMs : clock.tick;
    const difference = target - clock.shown;
    const far = Math.abs(difference) > 960;
    // The player went to another place, or on to the next notes to wait for: glide there, so that the eye can follow.
    if (following && (far || difference < -240 || state.listener!.waits)) clock.shown = Math.abs(difference) < 2 ? target : clock.shown + difference * Math.min(1, (now - lastFrame) / 120);
    // Large differences are real jumps (restart, new piece); small ones are drift.
    else if (far || !clock.running) clock.shown = target;
    else {
        const step = Math.min(50, now - lastFrame) * clock.perMs;
        clock.shown += Math.max(0, step + (difference - step) * 0.1);
    }
    return clock.shown;
}

/** Waits at this place. */
function putAt(tick: number) {
    setClock(tick);
    clock.shown = tick;
    showPlace(barAt(tick));
}

// ---------------------------------------------------------------- Drawing

let lastFrame = 0;
/** What the finger came down on while the controls were still gliding. */
let touched: HTMLElement | null = null;
/** The button under the finger has done its work, after a glide or a long press, so a click of the same finger means nothing. */
let isAnswered = false;
let api: alphaTab.AlphaTabApi;
/** Where to begin once the player has loaded the notes, or null if it has. */
let startAt: number | null = null;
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
    drag.step(now - lastFrame);
    pull.step(now - lastFrame);
    takeReports(now);
    setStyle(notice, 'transform', `translateY(calc(-100% + ${stage.offsetTop + freeHeight() - 8}px))`);
    const timeline = state.timeline;
    if (timeline) {
        const tick = currentTick(now);
        // The controls have changed their height. Without them, while playing, the heading only changes if it has to.
        const room = roomAtFirst(timeline);
        if (room !== headingPlace.room && (!isShownPlaying() || (!headingPlace.isBeside && room < headingPlace.height))) fitHeading(timeline);
        if (state.layout === 'ribbon') drawRibbon(timeline, tick, now - lastFrame);
        else drawLines(timeline, tick, now - lastFrame);
        progress.style.transform = `scaleX(${Math.min(1, tick / timeline.endTick)})`;
    }
    lastFrame = now;
}

/** Where the heading goes, see fitHeading(): above the first line or left of it. "x" is its left edge in the ribbon, and "room" what it was fitted to. */
let headingPlace = { height: 0, x: 0, isBeside: false, room: 0 };
/** Narrower than this, a title would break into too many lines. */
const LEAST_BESIDE = 120;

/** How far the first line is from the top of its place, given the room above and below it. A heading above it needs some of that. */
const aboveFirst = (room: number) => Math.max(0, room / 2, Math.min(room, headingPlace.isBeside ? 0 : headingPlace.height));

/** The height that is left over next to the first line. */
const roomAtFirst = ({ lines: [first] }: Timeline) => (state.layout === 'ribbon' ? freeHeight() : slotsNow().slot) - (first?.height ?? 0);

/** Chooses the place and the size of the heading, or hides it if there is no room at all. Measuring it for every frame would be slow. */
function fitHeading(timeline: Timeline) {
    const [first] = timeline.lines;
    const room = roomAtFirst(timeline);
    heading.className = state.layout;
    heading.style.width = heading.style.maxWidth = '';
    setStyle(heading, 'display', '');
    heading.hidden = !first || !heading.textContent!.trim();
    headingPlace = { height: 0, x: 0, isBeside: false, room };
    if (heading.hidden) return;
    const start = stage.clientWidth * MARKER - timeline.smoothX(0, state.barTicks / 2);
    // On its side, a phone has room left of the first line, but hardly any above.
    if (state.layout === 'ribbon' && start + first.left >= LEAST_BESIDE) {
        heading.classList.add('beside');
        heading.style.width = `${start + first.left}px`;
        headingPlace = { height: heading.offsetHeight, x: -start, isBeside: true, room };
        return;
    }
    if (state.layout === 'ribbon') {
        // All of it is on the screen at the first bar.
        const left = Math.max(0, start);
        headingPlace.x = left - start;
        heading.style.maxWidth = `${stage.clientWidth - left}px`;
    }
    if (heading.offsetHeight > room) heading.classList.add('small');
    if (heading.offsetHeight > room) heading.hidden = true;
    headingPlace.height = heading.offsetHeight;
}

function placeHeading(x: number, y: number) {
    if (!heading.hidden) heading.style.transform = `translate3d(${x}px, ${y}px, 0)`;
}

const isShownPlaying = () => document.body.classList.contains('playing');
/** The height above the controls. */
const freeHeight = () => (controls.offsetHeight ? controls.offsetTop - stage.offsetTop : stage.clientHeight);

function drawRibbon(timeline: Timeline, tick: number, passed: number) {
    const line = timeline.lines[0];
    if (!line) return;
    const width = stage.clientWidth;
    // While paused, move up so that the controls cover as little as possible.
    const top = aboveFirst(freeHeight() - line.height) - line.top;
    const offset = width * MARKER - timeline.smoothX(tick, state.barTicks / 2);
    scoreEl.style.transform = `translate3d(${offset}px, ${top}px, 0)`;
    placeMarker(timeline, tick, passed, offset, () => top);
    const { height, x, isBeside } = headingPlace;
    placeHeading(offset + x, top + line.top + (isBeside ? (line.height - height) / 2 : -height));
    // Hide what is far off screen: very wide drawings are slow on phones.
    for (const tile of tiles) {
        const visible = tile.x + offset < width * 2 && tile.x + tile.w + offset > -width;
        setStyle(tile.el, 'display', visible ? '' : 'none');
        setStyle(tile.el, 'transform', '');
        setStyle(tile.el, 'opacity', '');
    }
}

/** How many lines there is room for, and the height for each. */
function slotsNow() {
    // The buttons for chords are high, so that there is room for only one line.
    const slots = isPanelOpen() && !isShownPlaying() ? 1 : state.slots;
    return { slots, slot: slots === 1 ? freeHeight() : stage.clientHeight / slots };
}

/** Each line keeps its place until it has been played, then the next unseen line replaces it. Nothing moves while you read it. */
const slotOf = (line: number, slots: number) => (((line - state.firstLine) % slots) + slots) % slots;

/** The line at the top of the screen while the lines scroll. Each one begins below the one before, and is at the top when it ends. */
function scrollTo(timeline: Timeline, tick: number, passed: number): number {
    const { slots, slot } = slotsNow();
    // At the start and at the end the page stands still.
    let top = Math.max(0, Math.min(timeline.linesAt(tick) - 1, timeline.lines.length - slots));
    const isHeld = !!state.moved;
    // The controls must not cover the line. Under a finger this would make the page leap from line to line, so it waits until then.
    if (!isShownPlaying() && !isHeld) top = Math.max(top, timeline.at(tick).line + 1 - Math.max(1, freeHeight() / slot));
    const last = state.scrolled ?? { top, rest: 0, isHeld };
    const jump = top - last.top;
    // Glide after small jumps, but do not run through half of the piece. A quick finger is no jump.
    const isJump = Math.abs(jump) > 0.1 && !(isHeld && last.isHeld);
    const rest = Math.abs(jump) > slots ? 0 : last.rest + (isJump ? jump : 0);
    state.scrolled = { top, rest: rest * Math.max(0, 1 - passed / 120), isHeld };
    return top - state.scrolled.rest;
}

function drawLines(timeline: Timeline, tick: number, passed: number) {
    const position = timeline.at(tick);
    const { slots, slot } = slotsNow();
    // Under a finger they are simply below each other, and always when they scroll.
    const top = state.isScrolling ? scrollTo(timeline, tick, passed) : (state.moved?.top ?? null);
    const topOf = (line: number) => {
        const room = slot - timeline.lines[line].height;
        return (top === null ? slotOf(line, slots) : line - top) * slot + (line ? Math.max(0, room / 2) : aboveFirst(room));
    };
    /** How far the drawing of a line is moved. */
    const shiftOf = (line: number) => topOf(line) - timeline.lines[line].top;
    const bottom = topOf(position.line) + timeline.lines[position.line].height;
    const isCovered = bottom > freeHeight() && !isShownPlaying();
    if (top === null && isCovered) state.firstLine = position.line;
    const first = top ?? position.line;
    scoreEl.style.transform = '';
    const isVisible = (line: number) => line >= 0 && line > first - 1 && line < first + slots;
    setStyle(heading, 'display', isVisible(0) ? '' : 'none');
    if (isVisible(0)) placeHeading(0, topOf(0) - headingPlace.height);
    for (const tile of tiles) {
        const visible = isVisible(tile.line);
        setStyle(tile.el, 'display', visible ? '' : 'none');
        if (!visible) continue;
        // Use a transform: alphaTab owns "top", and we read it again after redraws.
        setStyle(tile.el, 'transform', `translateY(${shiftOf(tile.line)}px)`);
        setStyle(tile.el, 'opacity', tile.line === position.line ? '1' : '0.6');
    }
    placeMarker(timeline, tick, passed, 0, shiftOf);
}

/** For the chosen marker. Made when it is first needed, and again after each drawing of the score. */
let lights: Lights | null = null;
let landings: { tempo: number; speeds: Speed[]; all: Point[] } | null = null;
/** How much the ball bounces. While nothing plays, it rests on its note. */
let bounce = 0;
/** The height that the notice takes at the bottom, with some space around it. */
const NOTICE = 36;
/** How long it stays where it is after a tap on "Skip", in milliseconds. */
const STAY = 3000;
let skippedAt = -STAY;

/** "x" and "yOf" say how far the drawing of a line is moved. */
function placeMarker(timeline: Timeline, tick: number, passed: number, x: number, yOf: (line: number) => number) {
    const { marker } = opened.score.look;
    const at = timeline.at(tick);
    const line = timeline.lines[at.line];
    const top = yOf(at.line) + line.top;
    // It must not cover the notes that are played next. But someone who taps "Skip" several times must not miss it.
    if (performance.now() - skippedAt > STAY) notice.classList.toggle('left', top + line.height > freeHeight() - NOTICE && x + at.x > stage.clientWidth / 2);
    if (cursor.hidden !== (marker !== 'line')) cursor.hidden = !cursor.hidden;
    if (ball.hidden !== (marker !== 'ball')) ball.hidden = !ball.hidden;
    // While the score waits, the notes to play next light up at once.
    if (marker === 'notes') (lights ??= new Lights(scoreEl, momentsOf(api.score!))).show(state.listener?.waits ? clock.tick : tick);
    else lights?.clear();
    if (marker === 'line') placeCursor(x + at.x, top, line.height);
    if (marker === 'ball') placeBall(timeline, tick, passed, x, yOf);
}

function placeBall(timeline: Timeline, tick: number, passed: number, x: number, yOf: (line: number) => number) {
    if (landings?.tempo !== tempo()) {
        const speeds = speedsOf(api.score!, tempo());
        landings = { tempo: tempo(), speeds, all: landingsOf(timeline, pulsesOf(api.score!.masterBars), speeds) };
    }
    const at = ballAt(landings.all, tick, timeline, landings.speeds);
    if (!at) return;
    const wanted = clock.running || state.listener ? 1 : 0;
    // Within about a tenth of a second.
    bounce = Math.abs(wanted - bounce) < 0.001 ? wanted : wanted + (bounce - wanted) * 0.8 ** (passed / 17);
    const height = bounce * hopHeight(at.time) * 4 * at.share * (1 - at.share);
    setStyle(ball, 'transform', `translate3d(${x + at.x}px, ${yOf(at.line) + at.y - 1 - height}px, 0)`);
    // Pressed flat for a moment at both ends of a hop.
    const flat = bounce * Math.max(0, 1 - Math.min(at.share, 1 - at.share) * 8) * 0.35;
    setStyle(ball.firstElementChild as HTMLElement, 'transform', `scale(${1 + flat * 0.7}, ${1 - flat})`);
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
    return window.innerWidth > window.innerHeight ? 'ribbon' : 'scroll';
}

function applyDisplaySettings() {
    const layout = chosenLayout();
    state.isScrolling = layout === 'scroll';
    state.layout = layout === 'ribbon' ? 'ribbon' : 'lines';
    settings.display.layoutMode = state.layout === 'ribbon' ? alphaTab.LayoutMode.Horizontal : alphaTab.LayoutMode.Page;
    settings.display.scale = state.settings.zoom[state.layout] * state.fit;
    scoreEl.className = state.layout;
    scoreEl.style.width = `${stage.clientWidth}px`;
}

function redraw() {
    if (!api.score) return;
    drag.finish();
    state.fit = 1;
    state.timeline = null;
    applyDisplaySettings();
    api.updateSettings();
    api.render();
}

function afterRender() {
    const bounds = api.boundsLookup;
    if (!bounds || !api.score) return;
    const timeline = new Timeline(bounds, endOf(api.score));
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
    state.firstLine = 0;
    state.scrolled = null;
    state.slots = Math.max(2, Math.min(4, Math.floor(stage.clientHeight / tallest)));
    state.timeline = timeline;
    readTiles();
    fitHeading(timeline);
    // The drawing is new, so the old notes are gone.
    lights = landings = null;
    message.textContent = '';
    showNumbers();
}

const tempo = () => state.settings.tempo ?? Math.round(state.baseTempo);

function showNumbers() {
    $('tempo').textContent = `♩ ${tempo()}`;
    $('size').textContent = `${Math.round(state.settings.zoom[state.layout] * state.fit * 100)}%`;
}

// ---------------------------------------------------------------- Loading

function showLook({ chosen, shown, marker }: LookState) {
    applyLook(settings, shown);
    showLookChoice(chosen);
    showMarkerChoice(marker);
}

let lastTouch = 0;
/** Nobody who has just touched the screen wants to wait. */
const CALM = 3000;

/** Waits until nothing moves, for work that would make the score stutter. */
export async function whenQuiet() {
    while (isShownPlaying() || state.listener || state.moved || clock.running || performance.now() - lastTouch < CALM) await new Promise(done => setTimeout(done, 500));
}

export function changeLook(look: LookState) {
    // "Auto" often means the same colours as before, and drawing takes a while.
    const isSame = look.shown === opened.score.look.shown;
    opened.score.look = look;
    if (opened.asked) opened.asked.look = look;
    showLook(look);
    if (!isSame) redraw();
}

export function showFavourite(favourite: boolean) {
    opened.score.favourite = favourite;
    favouriteButton.ariaPressed = String(favourite);
}

/** The arrangements of the last piece, for comparing them back and forth. */
let made = { xml: '', from: 'piano' as Instrument, strumming: '', results: new Map<string, Arrangement>() };

/** What is on the screen, for showing it again after a change. "asked" is there only for a preview. */
let opened: { score: Extract<ToView, { type: 'open' }>; asked: Extract<ToView, { type: 'arrange' }> | null };
let semitonesNow = 0;

/** Shows a piece as it would be on another instrument, and tells the app. */
export function openArrangement(message: Extract<ToView, { type: 'arrange' }>, tick?: number) {
    const { xml, mark, from, instrument, version, semitones, strumming, settings, playsRepeats, look } = message;
    let arrangement: Arrangement;
    try {
        if (made.xml !== xml || made.from !== from) made = { xml, from, strumming: '', results: new Map() };
        const chosen = version === 'strum' && strumming ? JSON.stringify(strumming) : made.strumming;
        // Every change of a chord makes another large file, so keep only the last one.
        if (chosen !== made.strumming) for (const name of made.results.keys()) if (name.endsWith('changed')) made.results.delete(name);
        made.strumming = chosen;
        const name = (key: number | null) => `${instrument} ${version} ${key}${version === 'strum' && strumming ? ' changed' : ''}`;
        arrangement = made.results.get(name(semitones)) ?? arrange(xml, instrument, version, semitones, mark, strumming, from);
        // The easiest key is the same as that key when it is chosen by name.
        for (const key of [semitones, arrangement.semitones]) made.results.set(name(key), arrangement);
    } catch (error) {
        sendFailure(error);
        return;
    }
    semitonesNow = arrangement.semitones;
    show({ score: { type: 'open', xml: arrangement.xml, settings: { ...settings, tempo: settings.tempo ?? arrangement.tempo }, playsRepeats, instrument, look }, asked: message }, tick === undefined ? undefined : { tick });
    send({ type: 'arranged', asked: { version, semitones }, ...arrangement });
}

/** Easier versions of the last piece, for comparing them back and forth. Only a few, because they are large. */
let easier = { xml: '', results: new Map<string, Eased>() };
const MAX_EASIER = 5;

/** Shows a piano piece as it would be when it is easier, and tells the app. */
export function openEased({ xml, mark, easing, settings, playsRepeats, look }: Extract<ToView, { type: 'ease' }>) {
    try {
        // The bars stay as long as they are, so the user can compare the same place.
        const place = easier.xml === xml ? { tick: clock.tick } : undefined;
        if (!place) easier = { xml, results: new Map() };
        const { results } = easier;
        const name = JSON.stringify([easing.reach, easing.notes, easing.rhythm, easing.semitones]);
        const eased = results.get(name) ?? ease(xml, easing, mark);
        results.delete(name);
        results.set(name, eased);
        if (results.size > MAX_EASIER) results.delete(results.keys().next().value!);
        show({ score: { type: 'open', xml: eased.xml, settings: { ...settings, tempo: settings.tempo ?? eased.tempo }, playsRepeats, instrument: 'piano', look }, asked: null }, place);
        send({ type: 'eased', asked: easing, ...eased });
    } catch (error) {
        sendFailure(error);
    }
}

/** Shows a score, from the bar with the number "at" (counted from 0 as shown). */
export const openScore = (score: Extract<ToView, { type: 'open' }>) => show({ score, asked: null });

/** The same piece again after a change, at a tick or from a bar of the file. */
const showAgain = (changes: { xml?: string }, place: { tick: number } | { bar: number }) => show({ ...opened, score: { ...opened.score, ...changes } }, place);

function show(what: typeof opened, place?: { tick: number } | { bar: number }) {
    drag.finish();
    pull.finish();
    opened = what;
    const { mark, settings: playSettings, playsRepeats, at = 0, favourite = false, instrument, look } = what.score;
    showFavourite(favourite);
    showLook(look);
    heading.hidden = true;
    const [title, composer] = heading.children;
    title.textContent = what.score.title ?? '';
    composer.textContent = what.score.composer ?? '';
    try {
        stopFollowing();
        api.stop();
        const strummed = hasStrings(instrument) ? openStrummed(what.score.xml, instrument) : null;
        state.strumming = strummed && strummed.strumming;
        const withRepeats = playSettings.repeats ?? playsRepeats;
        const { xml, order, numbers, hasRepeats, tempo: suggested } = unfold(strummed?.xml ?? what.score.xml, mark, withRepeats);
        Object.assign(state, { order, numbers });
        showRepeats(withRepeats ? 'play' : 'skip');
        $('repeats-option').hidden = !hasRepeats;
        const { score, xml: prepared } = loadFor(xml, instrument, settings, playSettings.staves, !!state.strumming);
        // Strummed on steel, the chords stand out from the piano. A ukulele always has nylon strings.
        const strings = instrument === 'ukulele' ? 'nylon' : (playSettings.strings ?? (state.strumming ? 'steel' : 'nylon'));
        if (hasStrings(instrument)) setStringSound(score, strings, !!state.strumming);
        showStrings(strings);
        $('strings-option').hidden = instrument !== 'guitar';
        // A page with only words and chords doesn't tell it.
        $('time-option').hidden = !strummed || strummed.hasMelody || !!what.asked;
        const { timeSignatureNumerator, timeSignatureDenominator } = score.masterBars[0];
        showTime(`${timeSignatureNumerator}/${timeSignatureDenominator}` as TimeChoice);
        $('melody-option').hidden = !strummed?.hasMelody;
        document.body.classList.toggle('strummed', !!state.strumming);
        $('change-chords').hidden = !state.strumming;
        // The preview has more room for it, and the user does not know it yet.
        $('change-chords').querySelector('span')!.textContent = what.asked ? 'Change chords and strumming' : 'Chords';
        // Also when it is shown for piano, because the next change of a chord would write all strums again.
        $('correct').hidden = hasStrumming(what.score.xml);
        $('staves-option').hidden = !hasStrings(instrument) || !!state.strumming;
        showStaves(playSettings.staves ?? 'both');
        $('lyrics-option').hidden = !prepared.includes('<lyric');
        applyLyrics(playSettings.lyrics ?? true);
        const bar = score.masterBars[Math.min(1, score.masterBars.length - 1)];
        state.barTicks = bar.calculateDuration();
        setStartTempo(score, suggested);
        state.baseTempo = score.tempo;
        state.timeline = null;
        state.fit = 1;
        state.settings = playSettings;
        showWaits(playSettings.waits ? 'wait' : 'follow');
        showHand(playSettings.hand ?? 'both');
        showListening(score);
        state.bars = score.masterBars.map(b => ({ start: b.start, end: b.start + b.calculateDuration() }));
        setLoop(null);
        seek.max = String(state.bars.length - 1);
        showLayout(playSettings.layout);
        showOptions(false);
        const tick = place && 'tick' in place ? place.tick : undefined;
        if (tick === undefined) openPanel(false);
        for (const key of toggleNames) toggles[key].checked = playSettings[key] ?? true;
        applyTempo();
        // If the bar is left out, as a first ending may be, go on after it.
        const shown = place && 'bar' in place ? order.findIndex(bar => bar >= place.bar) : at;
        const start = tick ?? state.bars[shown]?.start ?? 0;
        putAt(start);
        startAt = start;
        applyDisplaySettings();
        api.updateSettings();
        loadSounds(score, instrument === 'ukulele');
        // Show every part: piano files sometimes store the hands as two parts.
        api.renderScore(score, score.tracks.map(t => t.index));
        if (isPanelOpen()) showChords();
    } catch (error) {
        state.timeline = null;
        message.textContent = `Could not open this score. ${error instanceof Error ? error.message : error}`;
    }
}

// ---------------------------------------------------------------- Chords

function placeOf(tick: number): Place {
    const shown = barAt(tick);
    const { start, end } = state.bars[shown];
    const { timeSignatureNumerator: beats, timeSignatureDenominator: beatType } = api.score!.masterBars[shown];
    const fifths = api.score!.tracks[0].staves[0].bars[shown].keySignature;
    // The player rounds its position.
    return { bar: state.order[shown], at: fromTicks(Math.max(0, tick + 10 - start)), length: fromTicks(end - start), time: { beats, beatType }, fifths };
}

// The player's position is not exact.
const isWithin = (tick: number, { startTick, endTick }: { startTick: number; endTick: number }) => tick + 10 >= startTick && tick < endTick;

/** Nobody can play outside of a loop, so going there ends it. */
function leaveLoop(tick: number) {
    const range = loopRange();
    if (range && !isWithin(tick, range)) setLoop(null);
}

function goTo(tick: number) {
    leaveLoop(tick);
    putAt(tick);
    if (startAt !== null) startAt = tick;
    if (api.isReadyForPlayback) api.tickPosition = tick;
    if (isPanelOpen()) showChords();
}

function showChords() {
    showChordPanel({ strumming: state.strumming!, place: placeOf(clock.tick), host: { change: changeStrumming, goTo: at => goTo(state.bars[barAt(clock.tick)].start + toTicks(at)) } });
}

function changeStrumming(strumming: Strumming) {
    const { score, asked } = opened;
    if (asked) {
        const original = strumming.chords.map(p => ({ ...p, chord: moveChord(p.chord, -semitonesNow) }));
        // From now on, the key stays as it is.
        openArrangement({ ...asked, semitones: semitonesNow, strumming: { ...strumming, chords: original }, settings: state.settings }, clock.tick);
        return;
    }
    const xml = strumAgain(score.xml, score.instrument as StringInstrument, strumming);
    showAgain({ xml }, { tick: clock.tick });
    send({ type: 'changed', xml });
}

function openChords(tick = clock.tick) {
    if (!api.score || !state.strumming) return;
    stopFollowing();
    api.pause();
    // Otherwise the settings could still come up.
    pull.finish();
    showOptions(false);
    fold(false);
    openPanel(true);
    goTo(tick);
}

/** The beat below a chord that was tapped. While the user changes chords, a tap anywhere on the score counts. */
function tappedBeat({ target, clientX, clientY }: MouseEvent): number | null {
    const tile = tiles.find(t => t.el.contains(target as Node));
    const systems = api.boundsLookup?.staffSystems;
    if (!tile || !state.timeline || !systems) return null;
    const box = tile.el.getBoundingClientRect();
    const [x, y] = [clientX - box.left + tile.x, clientY - box.top + tile.y];
    const line = state.layout === 'ribbon' ? 0 : tile.line;
    const staffTop = systems[line]?.bars[0]?.bars[0]?.visualBounds.y;
    if (staffTop === undefined || (y > staffTop && !isPanelOpen())) return null;
    return closest(state.timeline.points.filter(p => p.line === line), p => Math.abs(p.x - x))?.tick ?? null;
}

// ---------------------------------------------------------------- Player

const toggleNames = ['sound', 'metronome', 'countIn', 'melody'] as const;

function applySound() {
    if (!api.score) return;
    const { sound, melody } = state.settings;
    const [chords, ...others] = api.score.tracks;
    if (state.strumming) {
        api.changeTrackVolume([chords], sound ? 0.9 * volumeFor([chords]) : 0);
        // Measured on three songs: this way, both are about equally loud.
        api.changeTrackVolume(others, sound && melody !== false ? 1.5 * volumeFor(others) : 0);
    } else api.changeTrackVolume(api.score.tracks, sound ? volumeFor(api.score.tracks) : 0);
    api.metronomeVolume = state.settings.metronome ? 1 : 0;
    api.countInVolume = state.settings.countIn ? 1 : 0;
}

function playPause() {
    if (state.listener) return stopFollowing();
    if (!api.isReadyForPlayback || !state.timeline) return;
    if (clock.tick >= state.timeline.endTick - 1) api.tickPosition = 0;
    applySound();
    api.playPause();
}

// ------------------------------------------------------------- Following

/** Whether the score is to wait for the right notes. With chords to strum, nobody plays exactly the notes shown. */
const isWaiting = () => !!state.settings.waits && !state.strumming;

/** What the button for listening does now, and the settings that belong to it. */
function showListening(score: alphaTab.model.Score) {
    followButton.querySelector('span')!.textContent = isWaiting() ? 'Wait for me' : 'Follow me';
    $('waits-option').hidden = !!state.strumming;
    const { instrument } = opened.score;
    const staves = playedStaves(score, instrument);
    $('hand-option').hidden = !isWaiting() || staves.length < 2;
    const names = instrument === 'piano' && staves.length === 2 ? [0, 1].map(i => handName(i, 2, '')) : ['Upper staff', 'Lower staff'];
    for (const [i, name] of names.entries()) $('hand').querySelectorAll('button')[i + 1].textContent = name;
}

function follow() {
    if (!api.score || !state.timeline || state.listener) return;
    const practice = isWaiting() ? practiceOf(api.score, opened.score.instrument, state.settings.hand) : null;
    // People begin at the start of a bar when they play themselves, unless the score waits for them.
    const places = practice ? practice.steps.map(s => s.tick) : state.bars.map(b => b.start);
    const range = loopRange();
    const first = practice ? stepFrom(places.filter(tick => !range || isWithin(tick, range)), clock.tick) : places[barAt(clock.tick)];
    if (first === undefined) return showStatus('There are no notes to wait for', true, 4);
    api.pause();
    // Where the player was expected last.
    let from = first;
    setClock(from);
    let begun = false;
    const onHeard = ({ tick, ticksPerSecond, certainty }: Heard) => {
        if (state.moved) return;
        if (practice && endRound(tick)) return;
        Object.assign(clock, { tick, at: performance.now(), perMs: ticksPerSecond / 1000, running: true });
        // Chords may begin only after an upbeat, where the marker waits.
        begun ||= ticksPerSecond > 0 && tick > from + 60;
        showStatus(practice ? 'Waiting for you' : begun ? 'Listening' : state.strumming ? 'Start strumming, best without singing' : 'Listening: start playing', certainty < 0.3);
    };
    const onEnd = (error?: unknown) => {
        stopFollowing();
        const refused = error instanceof DOMException && error.name === 'NotAllowedError';
        showStatus(
            refused ? 'To follow you, the app needs the microphone. You can allow it in the phone’s settings.' : error ? 'The microphone could not be started.' : 'Listening was interrupted.',
            true,
            6
        );
    };
    const listener = listen(practice ?? pieceOf(api.score, state.order, tempo(), !!state.strumming), from, onHeard, onEnd);
    state.listener = {
        ...listener,
        waits: !!practice,
        places,
        goTo(tick) {
            from = tick;
            begun = false;
            listener.goTo(tick);
        }
    };
    showStatus('Starting the microphone', true);
    showMode();
}

/** The first of these places from here on, or the last one of all. The player of the sounds rounds its position. */
const stepFrom = (places: number[], tick: number) => places.find(place => place >= tick - 10) ?? places.at(-1);

/** Ends practising after the last note, or begins the loop again. Returns whether it did. */
function endRound(tick: number): boolean {
    const range = loopRange();
    if (range && tick >= range.endTick) {
        state.listener!.goTo(range.startTick);
        return true;
    }
    if (tick < state.bars.at(-1)!.end) return false;
    // So that the next start is from the top.
    clock.tick = tick;
    stopFollowing();
    showStatus('That was the last note', false, 4);
    return true;
}

function stopFollowing() {
    if (!state.listener) return;
    const { waits } = state.listener;
    state.listener.stop();
    state.listener = null;
    showStatus('');
    showMode();
    // The next start, in either way, goes on from here, or from the top after the end.
    // What was heard last is not quite exact.
    const atEnd = clock.tick >= state.bars.at(-1)!.end - (waits ? 0 : 960);
    setClock(atEnd ? 0 : clock.tick);
    api.tickPosition = clock.tick;
}

let statusTimer = 0;
/** Shows a short text at the bottom, for some seconds or until the next one. */
function showStatus(text: string, unsure = false, seconds?: number) {
    clearTimeout(statusTimer);
    if (listening.textContent !== text) listening.textContent = text;
    listening.classList.toggle('unsure', unsure);
    listening.hidden = !text;
    if (seconds) statusTimer = window.setTimeout(() => showStatus(''), seconds * 1000);
}

const isMoving = () => !!state.listener || !!state.moved?.goesOn || api.playerState === alphaTab.synth.PlayerState.Playing;

/** The controls make room for the score while it moves. */
function showMode() {
    document.body.classList.toggle('playing', isMoving());
    skipButton.hidden = !state.listener?.waits;
    if (!isMoving() && isPanelOpen()) showChords();
}

function applyTempo() {
    api.playbackSpeed = tempo() / state.baseTempo;
}

function showPlace(bar: number) {
    seek.value = String(bar);
    seek.style.setProperty('--share', `${(100 * bar) / Math.max(1, state.bars.length - 1)}%`);
    const number = numberOf(bar);
    const time = timeOf(state.order, bar);
    const again = time > 1 ? `${time}${{ 2: 'nd', 3: 'rd' }[time] ?? 'th'} time` : '';
    $('place').replaceChildren(`${number || '–'} / ${Math.max(...state.numbers)}`, ...(again ? [Object.assign(document.createElement('small'), { textContent: again })] : []));
    seek.setAttribute('aria-valuetext', `${number ? `Bar ${number}` : 'Upbeat'}${again && `, ${again}`}`);
}

/** The printed number of a bar. */
const numberOf = (bar: number) => state.numbers[state.order[bar]];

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

/** What the player repeats, or null as long as the loop has no end. */
function loopRange() {
    const { loop, bars } = state;
    return loop && loop.to !== null ? { startTick: bars[loop.from].start, endTick: bars[loop.to].end } : null;
}

function setLoop(loop: typeof state.loop) {
    state.loop = loop;
    const range = loopRange();
    api.playbackRange = range;
    api.isLooping = !!range;
    if (range) api.tickPosition = range.startTick;
    loopButton.querySelector('span')!.textContent = !loop ? 'Loop' : range ? `Bars ${numberOf(loop.from)}–${numberOf(loop.to!)} ✕` : `From ${numberOf(loop.from)} to…`;
    loopButton.classList.toggle('on', !!loop);
}

// ------------------------------------------------------- Moving by finger

/** What the finger moves: the ribbon to the side, or the lines up and down. */
function beginMove(): Track | null {
    const { timeline, listener, bars } = state;
    if (!timeline?.points.length) return null;
    const isPlaying = !listener && api.playerState === alphaTab.synth.PlayerState.Playing;
    const start = clock.shown;
    const moved = { goesOn: isPlaying, top: null as number | null };
    state.moved = moved;
    if (isPlaying) api.pause();
    putAt(start);
    const good = listener?.places ?? timeline.points.map(p => p.tick);
    const nearest = (tick: number) => closest(good, place => Math.abs(place - tick))!;
    const rest = (tick: number) => {
        state.moved = null;
        // Listening may have ended meanwhile.
        if (listener && state.listener) {
            leaveLoop(tick);
            putAt(tick);
            listener.goTo(tick);
        } else goTo(tick);
        if (isPlaying) api.play();
    };
    /** Every place on the way belongs to a moment in the music, and the finger moves from one to the other. */
    const moveAlong = (placeOf: (tick: number) => number, tickOf: (place: number) => number): Track => ({
        from: placeOf(start),
        least: placeOf(0),
        most: placeOf(good.at(-1)!),
        restAt: place => placeOf(nearest(tickOf(place))),
        onMove: place => putAt(tickOf(place)),
        onRest: place => rest(nearest(tickOf(place)))
    });
    if (state.layout === 'ribbon') {
        const reach = state.barTicks / 2;
        return moveAlong(tick => timeline.smoothX(tick, reach), x => timeline.tickAt(x, reach));
    }
    const { slots, slot } = slotsNow();
    if (state.isScrolling) return moveAlong(tick => timeline.linesAt(tick) * slot, y => timeline.tickAtLines(y / slot));
    const { line } = timeline.at(start);
    /** The line to go on from stays where it is on the screen, with so many lines above it. */
    const above = slotOf(line, slots);
    const lineOf = (y: number) => Math.round(y / slot) + above;
    /** Its first beat, or the same place as before. */
    const tickOf = (y: number) => {
        const next = lineOf(y);
        return next === line ? start : (timeline.points.find(p => p.line === next)?.tick ?? start);
    };
    return {
        from: (line - above) * slot,
        least: -above * slot,
        most: (timeline.lines.length - 1 - above) * slot,
        restAt: y => Math.round(y / slot) * slot,
        onMove(y) {
            moved.top = y / slot;
            putAt(tickOf(y));
        },
        onRest(y) {
            state.firstLine = lineOf(y) - above;
            const tick = tickOf(y);
            rest(listener?.waits ? stepFrom(good, tick)! : listener ? bars[barAt(tick)].start : tick);
        }
    };
}

const drag = createDrag(() => (state.layout === 'ribbon' ? 'x' : 'y'), beginMove);
const fingerOf = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY, at: e.timeStamp });
stage.addEventListener('pointerdown', e => {
    if (e.isPrimary && !e.button) drag.down(fingerOf(e));
});
/** After the finger has come down on an element. */
function followFinger(el: HTMLElement, by: typeof drag) {
    el.addEventListener('pointermove', e => {
        if (e.isPrimary && by.move(fingerOf(e)) && !el.hasPointerCapture(e.pointerId)) el.setPointerCapture(e.pointerId);
    });
    for (const type of ['pointerup', 'pointercancel'] as const) el.addEventListener(type, e => e.isPrimary && by.up(e.timeStamp));
}
followFinger(stage, drag);
// Any button counts from where the score comes to rest.
document.addEventListener('pointerdown', e => {
    lastTouch = performance.now();
    touched = null;
    isAnswered = false;
    if (!stage.contains(e.target as Node)) drag.finish();
}, true);

api = new alphaTab.AlphaTabApi(scoreEl, settings);
const loadSounds = makeSounds(api);
api.postRenderFinished.on(afterRender);
api.error.on(error => {
    message.textContent = `Something went wrong: ${error.message}`;
});
api.playerReady.on(() => {
    playButton.disabled = followButton.disabled = seek.disabled = loopButton.disabled = false;
    // Right after this, alphaTab sets the volume of each part itself.
    queueMicrotask(applySound);
});
api.midiLoaded.on(() => {
    const start = startAt;
    startAt = null;
    // The player forgets it when it loads the notes again. This goes to the start of the loop.
    const range = loopRange();
    if (range) api.playbackRange = range;
    if (start) api.tickPosition = start;
});
api.playerPositionChanged.on(e => {
    // Stopping the old score is reported late, when the new one already has its place.
    if (state.listener || state.moved || startAt !== null) return;
    // During the count-in the player runs but the position stands still, so the
    // clock starts on the first position after it.
    const running = api.playerState === alphaTab.synth.PlayerState.Playing && !e.isSeek && e.currentTick > 0;
    report({ tick: e.currentTick, perMs: (e.modifiedTempo * 960) / 60000, running });
});
api.playerStateChanged.on(e => {
    showMode();
    if (e.state !== alphaTab.synth.PlayerState.Playing && !state.listener && !state.moved) report({ running: false });
});

stage.addEventListener('click', event => {
    if (!drag.isTap()) return;
    const tick = state.strumming && !isMoving() ? tappedBeat(event) : null;
    if (tick === null) playPause();
    else openChords(tick);
});
$('change-chords').addEventListener('click', () => openChords());
$('chord-listen').addEventListener('click', playPause);
$('chord-done').addEventListener('click', () => openPanel(false));
playButton.addEventListener('click', playPause);
followButton.addEventListener('click', follow);
skipButton.addEventListener('click', () => {
    skippedAt = performance.now();
    if (!state.listener) return;
    clock.tick = state.listener.places.find(tick => tick > clock.tick) ?? state.bars.at(-1)!.end;
    state.listener.goTo(clock.tick);
});
// Never listen while something else is on the screen.
document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    drag.finish();
    stopFollowing();
});
$('restart').addEventListener('click', () => {
    api.stop();
    if (startAt !== null) startAt = 0;
    state.firstLine = 0;
    setClock(0);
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
const showLayout = makeChoice<PlaySettings['layout']>('layout', layout => {
    state.settings.layout = layout;
    redraw();
    remember();
});
const showStaves = makeChoice<NonNullable<PlaySettings['staves']>>('staves', staves => {
    if (!api.score) return;
    state.settings.staves = staves;
    setInstrument(api.score, opened.score.instrument, staves);
    redraw();
    remember();
});
type TimeChoice = '4/4' | '3/4' | '2/4' | '6/8';
const showTime = makeChoice<TimeChoice>('time', choice => {
    const { score } = opened;
    const [beats, beatType] = choice.split('/').map(Number);
    const bar = state.order[barAt(clock.tick)];
    const xml = changeTime(score.xml, score.instrument as StringInstrument, { beats, beatType });
    showAgain({ xml }, { bar });
    // Showing the piece again closes the settings.
    showOptions(true);
    send({ type: 'changed', xml });
});
const showLyricsChoice = makeChoice<'show' | 'hide'>('lyrics', choice => {
    state.settings.lyrics = choice === 'show';
    applyLyrics(state.settings.lyrics);
    redraw();
    remember();
});
function applyLyrics(isShown: boolean) {
    showLyricsChoice(isShown ? 'show' : 'hide');
    settings.notation.elements.set(alphaTab.NotationElement.EffectLyrics, isShown);
}
const showRepeats = makeChoice<'play' | 'skip'>('repeats', choice => {
    state.settings.repeats = choice === 'play';
    showAgain({}, { bar: state.order[barAt(clock.tick)] ?? 0 });
    showOptions(true);
    remember();
});
const showWaits = makeChoice<'follow' | 'wait'>('waits', choice => {
    if (!api.score) return;
    state.settings.waits = choice === 'wait';
    showListening(api.score);
    remember();
});
/** How long a finger stays on a button until it counts as a long press, in milliseconds. */
const LONG = 500;
let pressTimer = 0;
let pressedAt = { x: 0, y: 0 };
// The same choice as in the settings, but quicker.
followButton.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button || state.strumming) return;
    pressedAt = fingerOf(e);
    clearTimeout(pressTimer);
    pressTimer = window.setTimeout(() => {
        // Letting go must not start it, also if the controls were still gliding.
        isAnswered = true;
        touched = null;
        // The one of the two that is not chosen.
        $('waits').querySelector<HTMLElement>('[aria-checked=false]')!.click();
        showStatus(state.settings.waits ? 'Now it waits for the right notes' : 'Now it moves along as you play', false, 3);
    }, LONG);
});
// Anywhere, because the button can move away under the finger.
document.addEventListener('pointermove', e => {
    if (Math.hypot(e.clientX - pressedAt.x, e.clientY - pressedAt.y) >= THRESHOLD) clearTimeout(pressTimer);
}, true);
for (const type of ['pointerup', 'pointercancel'] as const) document.addEventListener(type, () => clearTimeout(pressTimer), true);
followButton.addEventListener('contextmenu', e => e.preventDefault());
const showHand = makeChoice<'both' | Hand>('hand', hand => {
    state.settings.hand = hand === 'both' ? undefined : hand;
    remember();
});
const showStrings = makeChoice<Strings>('strings', strings => {
    if (!api.score) return;
    state.settings.strings = strings;
    setStringSound(api.score, strings, !!state.strumming);
    loadSounds(api.score, false);
    // Loading the notes again must not change the place.
    startAt = clock.tick;
    api.loadMidiForScore();
    remember();
});
const showLookChoice = makeChoice<LookState['chosen']>('look', look => send({ type: 'look', look }));
const showMarkerChoice = makeChoice<Marker>('marker', marker => send({ type: 'marker', marker }));
const options = $('options');
function showOptions(isOpen: boolean) {
    options.hidden = !isOpen;
    settingsButton.ariaExpanded = String(isOpen);
}
settingsButton.addEventListener('click', () => showOptions(settingsButton.ariaExpanded !== 'true'));

const isFolded = () => controls.classList.contains('folded');
/** Leaves only a notch of the controls, for those who turn the pages by hand. */
function fold(isAway: boolean) {
    controls.classList.toggle('folded', isAway);
    grip.ariaExpanded = String(!isAway);
}
grip.addEventListener('click', () => {
    showOptions(false);
    fold(!isFolded());
});

/** Over this distance the controls become a notch, or the settings appear. */
const FADE = 60;

/** Dragging the controls up brings the settings with them. Dragging them down puts first the settings and then the controls away. */
function beginPull(): Track | null {
    if (isPanelOpen()) return null;
    const wasFolded = isFolded();
    const wasOpen = !options.hidden;
    /** How much of the controls is on the screen. */
    const heightIf = (isAway: boolean, isOpen: boolean) => {
        fold(isAway);
        options.hidden = !isOpen;
        return document.body.clientHeight - controls.offsetTop;
    };
    const notch = heightIf(true, false);
    const low = heightIf(false, false);
    const full = heightIf(false, true);
    const onMove = (height: number) => {
        // The rest is still below the screen.
        controls.style.bottom = `${height - full}px`;
        options.style.opacity = String((height - low) / FADE);
        const shown = Math.min(1, (height - notch) / FADE);
        controls.style.setProperty('--shown', String(shown));
        controls.style.clipPath = shown < 1 ? `inset(0 calc((50% - var(--half)) * ${1 - shown}) round 12px 12px 0 0)` : '';
    };
    const from = wasFolded ? notch : wasOpen ? full : low;
    onMove(from);
    return {
        from,
        // One pull does not put away both, or bring back both.
        least: wasOpen ? low : notch,
        most: wasFolded ? low : full,
        restAt: height => closest([notch, low, full], place => Math.abs(place - height))!,
        onMove,
        onRest(height) {
            controls.style.bottom = controls.style.clipPath = options.style.opacity = '';
            controls.style.removeProperty('--shown');
            fold(height === notch);
            showOptions(height === full);
        }
    };
}
const pull = createDrag(() => 'y', beginPull);
controls.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button) return;
    // This moves the controls to their place at once, so the finger may no longer be on the same button.
    const isGliding = !!controls.style.bottom;
    touched = isGliding ? (e.target as Element).closest<HTMLElement>('button, label') : null;
    // Between the buttons it only stops them, whatever comes to lie under the finger.
    isAnswered = isGliding && !touched;
    pull.finish();
    // The slider needs the finger for itself.
    if (e.target !== seek) pull.down(fingerOf(e));
});
followFinger(controls, pull);
// Android sends no click if a button moves away under the finger.
document.addEventListener('pointerup', e => {
    if (!touched || !e.isPrimary || !pull.isTap()) return;
    isAnswered = true;
    touched.click();
}, true);
document.addEventListener('click', e => {
    // After pulling, the finger may let go on a button. Clicks without a pointer have no detail.
    const isPull = !pull.isTap() && controls.contains(e.target as Node);
    if (!e.detail || !(isAnswered || isPull)) return;
    e.stopPropagation();
    e.preventDefault();
}, true);
$('close').addEventListener('click', () => send({ type: 'close' }));
favouriteButton.addEventListener('click', () => {
    send({ type: 'favourite', favourite: favouriteButton.ariaPressed !== 'true' });
});
$('correct').addEventListener('click', () => {
    const shown = barAt(clock.tick);
    send({ type: 'correct', bar: state.order[shown] ?? 0, shown });
});
loopButton.addEventListener('click', nextLoopStep);
seek.addEventListener('input', () => {
    const bar = state.bars[Number(seek.value)];
    if (bar) goTo(bar.start);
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
if (audioSession) audioSession.type = 'playback';

Object.assign(window, { quavy: { api, state, clock } });
requestAnimationFrame(drawFrame);
