/** The screen for correcting a score: one bar at a time, next to its photo. */
import * as alphaTab from '@coderline/alphatab';
import { applyLook, hideNameRests, loadButtonFont, makeSettings, setStartTempo, soundFont } from './alphatab';
import { type Length, QUARTER } from './bar';
import { handName } from './check';
import { placeAllNames } from './chords';
import { Correction, isSame, type NoteInfo, type Place } from './correct';
import type { LookState, ToView } from './messages';
import { type ChordName, nameKinds, nameText, noChord, toneText, type Tone } from './names';
import { $, send } from './page';
import { findOnPhoto, PhotoView, type Picture, type Region } from './photo';

const stage = $('e-stage');
const sheet = $('e-sheet');
const scoreEl = $('e-score');
const mark = $('e-mark');
const canvas = $('e-photo').querySelector('canvas')!;
const listen = $<HTMLButtonElement>('e-listen');
const timeSelect = $<HTMLSelectElement>('e-time');
const seek = $<HTMLInputElement>('e-seek');
const buttons = [...$('e-note-tools').querySelectorAll('button')];

let score: Correction;
let bar = 0;
let notes: NoteInfo[] = [];
let selected: Place | null = null;
let mode: 'notes' | 'names' | 'signs' = 'notes';
/** For the names of chords: the chosen time in the bar, and the times that can be chosen. */
let time = 0;
let times: number[] = [];
let names: { at: number; name: ChordName }[] = [];
let turns: (number | null)[] = [];
let problems = new Map<number, string>();
let region: Region | null = null;
let isWide = false;
/** The photo that was asked for last, with its picture once it has arrived. Only one is kept, because they are large. */
let photo: { page: number; picture: Picture | null } | null = null;
/** Where each note was drawn, before shrinking. */
let drawn: { place: Place; x: number; y: number; w: number; h: number }[] = [];
let scale = 1;
/** Where each time of the bar is, on the screen before shrinking and on the photo. The times are in the units of QUARTER. */
let [columns, photoColumns]: { at: number; x: number }[][] = [[], []];
let staffTop = 0;
/** For scores that do not say how fast to play them. */
let suggested: number | null = null;

const photoView = new PhotoView(canvas);
const settings = makeSettings();
settings.core.includeNoteBounds = true;
settings.display.layoutMode = alphaTab.LayoutMode.Horizontal;
settings.display.scale = 1.4;
settings.notation.elements.set(alphaTab.NotationElement.EffectTempo, false);
// Each bar is drawn as a score of its own, so its number would always be 1.
settings.notation.elements.set(alphaTab.NotationElement.BarNumber, false);
const api = new alphaTab.AlphaTabApi(scoreEl, settings);

export function openEditor(message: Extract<ToView, { type: 'correct' }>) {
    applyLook(settings, message.look.shown);
    api.updateSettings();
    score = new Correction(message.xml);
    turns = message.turns;
    // As in the player, the chosen tempo is for the start of the piece, and later changes follow it.
    suggested = score.suggestedTempo(message.mark);
    if (message.tempo) api.playbackSpeed = message.tempo / loadBar(0).tempo;
    problems = score.problems();
    showBar(Math.max(0, Math.min(score.count - 1, message.bar)));
    $('message').textContent = '';
}

export function changeLook({ shown }: LookState) {
    applyLook(settings, shown);
    api.updateSettings();
    // It may have failed to open.
    if (score) refresh();
}

// ------------------------------------------------------------------- Showing

function showBar(index: number, select: Place | null = null) {
    bar = index;
    selected = select;
    time = 0;
    isWide = false;
    refresh();
}

const loadBar = (index: number) => {
    const { xml, named } = placeAllNames(score.barXml(index));
    const model = alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(xml), settings);
    hideNameRests(model, named);
    setStartTempo(model, suggested);
    return model;
};

/** Draws everything again after moving to another bar or changing something. */
function refresh() {
    bar = Math.min(bar, score.count - 1);
    notes = score.notes(bar);
    if (!selected || !notes.some(n => isSame(n, selected!))) selected = firstNote();
    names = score.names(bar);
    times = score.nameTimes(bar);
    time = times.findLast(t => t <= time) ?? 0;
    region = turns.length ? findOnPhoto(score, bar) : null;
    photoColumns = inColumns(notes.flatMap(n => (n.photo && n.photo.page === region?.page && !n.isGrace && !n.isBarRest ? [{ at: n.start, x: n.photo.x }] : [])), region?.bar);
    api.stop();
    drawn = [];
    mark.hidden = true;
    const model = loadBar(bar);
    // Without this, every bar would end like the end of a piece.
    for (const { bars } of model.tracks.flatMap(t => t.staves)) {
        for (const b of bars) if (b.barLineRight === alphaTab.model.BarLineStyle.Automatic) b.barLineRight = alphaTab.model.BarLineStyle.Regular;
    }
    api.renderScore(model, model.tracks.map(t => t.index));
    showTools();
    showPhotoArea();
    send({ type: 'bar', bar });
}

const inOrder = () => [...notes].sort((a, b) => a.part - b.part || a.staff - b.staff || a.start - b.start || Number(b.isGrace) - Number(a.isGrace) || (a.midi ?? 0) - (b.midi ?? 0));
const firstNote = (): Place | null => inOrder()[0] ?? null;

function select(place: Place | null) {
    selected = place;
    showTools();
    showMark();
    drawPhoto();
}

/** With the same numbers as in the player. */
function nameOf(bar: number): string {
    const numbers = score.numbers();
    return numbers[bar] ? `Bar ${numbers[bar]} of ${Math.max(...numbers)}` : 'Upbeat';
}

function showTools() {
    const problem = problems.get(bar);
    const info = selected && score.describe(bar, selected);
    $('e-title').textContent = nameOf(bar);
    $('e-problems').hidden = !problems.size;
    $('e-problems').textContent = `${problems.size} to check ›`;
    $('e-problem').hidden = !problem;
    $('e-problem').firstElementChild!.textContent = problem ?? '';
    $<HTMLButtonElement>('e-undo').disabled = !score.canUndo;
    $<HTMLButtonElement>('e-redo').disabled = !score.canRedo;
    $<HTMLButtonElement>('e-back').disabled = bar === 0;
    $<HTMLButtonElement>('e-forward').disabled = bar === score.count - 1;

    for (const button of buttons) {
        const { kind, alter } = button.dataset;
        button.disabled = !info || (info.isRest && (alter !== undefined || ['e-up', 'e-down', 'e-tie'].includes(button.id)));
        if (kind) button.classList.toggle('on', info?.kind === kind);
        if (alter) button.classList.toggle('on', !!info && !info.isRest && info.alter === Number(alter));
    }
    $('e-dot').classList.toggle('on', !!info?.dots);
    $('e-triplet').classList.toggle('on', !!info?.isTriplet);
    $('e-rest').classList.toggle('on', !!info?.isRest);
    $('e-tie').classList.toggle('on', !!info?.isTied);

    const signs = score.signs(bar);
    const count = Math.abs(signs.fifths);
    $('e-key').textContent = count ? `${count}${signs.fifths > 0 ? '♯' : '♭'}` : 'No ♯♭';
    const time = `${signs.beats}/${signs.beatType}`;
    if (![...timeSelect.options].some(o => o.value === time)) timeSelect.add(new Option(time));
    timeSelect.value = time;
    $<HTMLInputElement>('e-repeat-start').checked = signs.repeatStart;
    $<HTMLInputElement>('e-repeat-end').checked = signs.repeatEnd;
    seek.max = String(score.count - 1);
    seek.value = String(bar);
    $<HTMLButtonElement>('e-remove').disabled = score.count < 2;
    showNameTools();
    showClefs(signs.clefs.flatMap((staves, part) => staves.map((clef, i) => ({ part, staff: i + 1, clef }))));
}

function showClefs(staves: { part: number; staff: number; clef: string }[]) {
    $('e-clefs').replaceChildren(
        ...staves.map(({ part, staff, clef }, i) => {
            const label = document.createElement('label');
            const name = handName(i, staves.length, 'Clef');
            const choice = document.createElement('select');
            choice.setAttribute('aria-label', `Clef, ${name}`);
            choice.add(new Option('Treble clef', 'treble'));
            choice.add(new Option('Bass clef', 'bass'));
            if (clef === 'other') choice.add(new Option('Other clef', 'other'));
            choice.value = clef;
            choice.addEventListener('change', () => {
                if (choice.value !== 'other') change(() => score.setClef(bar, part, staff, choice.value as 'treble' | 'bass'));
            });
            label.append(`${name} `, choice);
            return label;
        })
    );
}

// ---------------------------------------------------------- Names of chords

const nameAt = (at: number) => names.find(n => n.at === at)?.name ?? null;
const setName = (name: ChordName | null) => change(() => score.setName(bar, time, name));

function radio(text: string, label: string, isChosen: boolean, onPress: () => void): HTMLButtonElement {
    const button = Object.assign(document.createElement('button'), { textContent: text, role: 'radio', ariaChecked: String(isChosen), ariaLabel: label });
    button.addEventListener('click', onPress);
    return button;
}

/** Shows the chosen one of a row that can be wider than the screen. */
function fill(id: string, choices: HTMLButtonElement[]) {
    const row = $(id);
    const { scrollLeft } = row;
    row.replaceChildren(...choices);
    row.scrollLeft = scrollLeft;
    row.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function showNameTools() {
    if (mode !== 'names') return;
    const name = nameAt(time);
    const isChord = !!name && name.kind !== 'none';
    const { beat } = score.beatsIn(bar);
    fill(
        'e-beats',
        times.map(at => {
            const own = nameAt(at);
            const number = `${Math.floor(at / beat) + 1}${at % beat ? '+' : ''}`;
            const button = radio(own ? nameText(own) : '·', `Beat ${number}: ${own ? nameText(own) : 'nothing'}`, at === time, () => selectTime(at));
            button.append(Object.assign(document.createElement('small'), { textContent: number }));
            return button;
        })
    );
    for (const button of rootButtons) {
        const { step, alter } = button.dataset;
        button.disabled = !!alter && !isChord;
        button.ariaPressed = String(isChord && (step ? name.root.step === step : name.root.alter === Number(alter)));
    }
    const listed = nameKinds.some(([text, kind]) => isChord && text === name.text && kind === name.kind);
    const kinds = isChord && !listed ? [[name.text, name.kind] as const, ...nameKinds] : nameKinds;
    fill(
        'e-kinds',
        kinds.map(([text, kind]) => {
            const button = radio(text || 'major', text || 'major', isChord && text === name.text && kind === name.kind, () => name && setName({ ...name, text, kind }));
            button.disabled = !isChord;
            return button;
        })
    );
    const bass = $<HTMLSelectElement>('e-bass');
    const own = isChord && name.bass ? toneText(name.bass) : '';
    bass.replaceChildren(new Option('No bass', ''), ...[...new Set([...(own ? [own] : []), ...bassTones])].map(tone => new Option(`/${tone}`, tone)));
    bass.value = own;
    bass.disabled = !isChord;
    for (const id of ['e-earlier', 'e-later', 'e-remove-name']) $<HTMLButtonElement>(id).disabled = !name;
    $<HTMLButtonElement>('e-no-chord').disabled = name?.kind === 'none';
}

const bassTones = ['C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B'];
const toneOf = (text: string): Tone => ({ step: text[0], alter: { b: -1, '#': 1 }[text[1]] ?? 0 });

const rootButtons = ['C', 'D', 'E', 'F', 'G', 'A', 'B', '-1', '1'].map(value => {
    const button = document.createElement('button');
    const alter = Number(value);
    if (alter) Object.assign(button, { className: 'music', textContent: alter < 0 ? '\uE260' : '\uE262', ariaLabel: alter < 0 ? 'Flat' : 'Sharp' }).dataset.alter = value;
    else Object.assign(button, { textContent: value, ariaLabel: `Chord on ${value}` }).dataset.step = value;
    button.addEventListener('click', () => {
        const name = nameAt(time);
        // Another letter was read wrong, but its kind is often right.
        if (!alter) setName({ ...(name && name.kind !== 'none' ? name : { kind: 'major', text: '', bass: null }), root: { step: value, alter: 0 } });
        else if (name) setName({ ...name, root: { ...name.root, alter: name.root.alter === alter ? 0 : alter } });
    });
    return button;
});
$('e-root').append(...rootButtons);
$('e-bass').addEventListener('change', () => {
    const [name, { value }] = [nameAt(time), $<HTMLSelectElement>('e-bass')];
    if (name) setName({ ...name, bass: value ? toneOf(value) : null });
});
$('e-no-chord').addEventListener('click', () => setName(noChord));
$('e-remove-name').addEventListener('click', () => setName(null));
for (const [id, by] of [['e-earlier', -1], ['e-later', 1]] as const) {
    $(id).addEventListener('click', () =>
        change(() => {
            const to = score.moveName(bar, time, by);
            if (to !== null) time = to;
            return to;
        })
    );
}

function selectTime(at: number) {
    time = at;
    showNameTools();
    showMark();
    drawPhoto();
}

/** In the order of time, with one place for each time, from the start of the bar to its end. */
function inColumns(all: typeof columns, edges?: { left: number; right: number }): typeof columns {
    const { length } = score.beatsIn(bar);
    const byTime = new Map<number, number[]>();
    for (const { at, x } of all) byTime.set(at, [...(byTime.get(at) ?? []), x]);
    const result = [...byTime].map(([at, xs]) => ({ at, x: Math.min(...xs) })).sort((a, b) => a.at - b.at);
    if (!edges) return result;
    if (result[0]?.at !== 0) result.unshift({ at: 0, x: edges.left });
    return [...result, { at: length, x: edges.right }];
}

/** Between two notes, the time goes on evenly. */
function columnOf(at: number, all: typeof columns): number | null {
    const next = all.findIndex(c => c.at >= at);
    if (next < 0) return all.at(-1)?.x ?? null;
    const [a, b] = [all[next - 1], all[next]];
    return !a || b.at === at ? b.x : a.x + ((b.x - a.x) * (at - a.at)) / (b.at - a.at);
}

function timeNear(x: number, all: typeof columns): number {
    const distance = (at: number) => Math.abs((columnOf(at, all) ?? 0) - x);
    return times.reduce((a, b) => (distance(b) < distance(a) ? b : a));
}

/** alphaTab does not tell where it drew the names, so look for their texts. Those of the top part come first. */
function nameBox(at: number): { x: number; y: number; w: number; h: number } | null {
    const name = nameAt(at);
    const column = columnOf(at, columns);
    if (!name || column === null) return null;
    const origin = scoreEl.getBoundingClientRect();
    const found = [...scoreEl.querySelectorAll('text')].flatMap(el => {
        if (el.textContent !== nameText(name)) return [];
        const { left, top, width, height } = el.getBoundingClientRect();
        return [{ x: (left - origin.left) / scale, y: (top - origin.top) / scale, w: width / scale, h: height / scale }];
    });
    const distance = (box: { x: number; y: number }) => Math.abs(box.x - column) + box.y / 10;
    return found.length ? found.reduce((a, b) => (distance(b) < distance(a) ? b : a)) : null;
}

// ------------------------------------------------------- Notes on the screen

api.postRenderFinished.on(() => {
    const systems = api.boundsLookup?.staffSystems ?? [];
    drawn = systems.length ? matchNotes(systems) : [];
    const staves = systems[0]?.bars[0]?.bars ?? [];
    const box = staves[0]?.visualBounds;
    staffTop = box?.y ?? 0;
    const beats = staves.flatMap(b => b.beats).filter(b => b.beat.graceType === 0 && !b.beat.isEmpty && !b.beat.isFullBarRest);
    columns = box ? inColumns(beats.map(b => ({ at: (b.beat.displayStart * QUARTER) / 960, x: b.onNotesX })), { left: box.x + 16, right: box.x + box.w }) : [];
    fitSheet();
});

/** Finds where alphaTab drew each of our notes, by staff, time and pitch. */
function matchNotes(systems: alphaTab.rendering.StaffSystemBounds[]): typeof drawn {
    const beats = systems.flatMap(s => s.bars).flatMap(b => b.bars).flatMap(b => b.beats);
    const used = new Set<unknown>();
    return notes.flatMap(note => {
        const nearby = beats
            .map(bounds => ({ bounds, beat: bounds.beat, staff: bounds.beat.voice.bar.staff }))
            .filter(({ beat, staff }) => !beat.style && staff.track.index === note.part && staff.index + 1 === note.staff && beat.graceType !== 0 === note.isGrace)
            // The written time. In playing, grace notes borrow time from the notes around them.
            .map(b => ({ ...b, distance: Math.abs(b.beat.displayStart - (note.start * 960) / QUARTER) }))
            .filter(b => b.distance < 30)
            .sort((a, b) => a.distance - b.distance);
        for (const { bounds, beat } of nearby) {
            if (note.midi === null) {
                if (!beat.isRest || beat.isEmpty || used.has(beat)) continue;
                used.add(beat);
                const { x, y, w, h } = bounds.visualBounds;
                // The box of a rest is as tall as the staff.
                return [{ place: note, x: Math.min(x, bounds.onNotesX - 6), y: y + h * 0.2, w: Math.max(w, 16), h: h * 0.6 }];
            }
            // Two equal notes at the same time are drawn as one.
            const same = bounds.notes?.filter(n => n.note.realValue === note.midi) ?? [];
            const found = same.find(n => !used.has(n)) ?? same[0];
            if (!found) continue;
            used.add(found);
            const { x, y, w, h } = found.noteHeadBounds;
            return [{ place: note, x, y, w, h }];
        }
        return [];
    });
}

/** Scales the bar to fill the space. A crowded bar stays readable and scrolls instead. */
function fitSheet() {
    const surface = scoreEl.querySelector<HTMLElement>('.at-surface');
    if (!surface) return;
    const [width, height] = [surface.offsetWidth, surface.offsetHeight];
    scale = Math.max(0.55, Math.min(1.5, stage.clientWidth / width, stage.clientHeight / height));
    scoreEl.style.width = `${width}px`;
    scoreEl.style.transform = `scale(${scale})`;
    sheet.style.width = `${width * scale}px`;
    sheet.style.height = `${height * scale}px`;
    showMark();
}

function showMark() {
    const named = mode === 'names' ? nameBox(time) : null;
    const column = columnOf(time, columns) ?? 0;
    const found = mode === 'names' ? (named ?? { x: column - 4, y: Math.max(4, staffTop - 34), w: 20, h: 24 }) : selected && drawn.find(d => isSame(d.place, selected!));
    mark.hidden = !found;
    mark.classList.toggle('empty', mode === 'names' && !named);
    if (!found) return;
    const pad = 4;
    Object.assign(mark.style, {
        left: `${found.x * scale - pad}px`,
        top: `${found.y * scale - pad}px`,
        width: `${found.w * scale + 2 * pad}px`,
        height: `${found.h * scale + 2 * pad}px`
    });
    mark.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

stage.addEventListener('click', e => {
    const at = sheet.getBoundingClientRect();
    const [x, y] = [(e.clientX - at.left) / scale, (e.clientY - at.top) / scale];
    const near = drawn.filter(d => Math.abs(d.x + d.w / 2 - x) < 24).map(d => d.y);
    // Above the staff, and above any high notes there.
    const isAbove = y < Math.min(staffTop, ...near) - 8;
    if (isAbove && mode !== 'names') showMode('names');
    if (mode === 'names') selectTime(timeNear(x, columns));
    else select(nearest(drawn.map(d => ({ place: d.place, x: d.x + d.w / 2, y: d.y + d.h / 2 })), x, y));
});

function nearest(all: { place: Place; x: number; y: number }[], x: number, y: number): Place | null {
    const distance = (p: { x: number; y: number }) => Math.hypot(p.x - x, p.y - y);
    return all.length ? all.reduce((a, b) => (distance(b) < distance(a) ? b : a)).place : selected;
}

// --------------------------------------------------------------------- Photo

function showPhotoArea() {
    const hasPhotos = turns.length > 0;
    $('e-photo').hidden = !hasPhotos;
    $('editor').classList.toggle('without-photo', !hasPhotos);
    if (!hasPhotos) return;
    if (region && photo?.page !== region.page) {
        photo = { page: region.page, picture: null };
        $('e-photo-note').textContent = 'Loading the photo…';
        send({ type: 'photo', page: region.page });
    } else if (!region) $('e-photo-note').textContent = 'This bar was not found on a photo.';
    drawPhoto();
}

export function showPhoto(page: number, data: string | null) {
    const asked = photo;
    if (asked?.page !== page) return;
    if (!data) {
        $('e-photo-note').textContent = 'The photo is missing.';
        return;
    }
    const image = new Image();
    image.onload = () => {
        asked.picture = { image, turns: turns[page - 1] ?? guessTurns(page, image) };
        drawPhoto();
    };
    image.onerror = () => {
        $('e-photo-note').textContent = 'The photo could not be opened.';
    };
    image.src = data;
}

/** Older scans did not record whether a photo was turned. Then some notes lie outside the photo as it is stored. */
function guessTurns(page: number, image: HTMLImageElement): number {
    const points = Array.from({ length: score.count }, (_, b) => score.notes(b)).flat().flatMap(n => (n.photo?.page === page ? [n.photo] : []));
    const isOutside = points.some(p => p.x > image.naturalWidth || p.y > image.naturalHeight);
    return isOutside ? 3 : 0;
}

function drawPhoto() {
    const picture = photo && photo.page === region?.page ? photo.picture : null;
    canvas.hidden = $('e-wide').hidden = !picture;
    $('e-wide').setAttribute('aria-pressed', String(isWide));
    if (picture) {
        $('e-photo-note').textContent = '';
        photoView.draw(picture, region!, isWide, mode === 'names' ? null : (notes.find(n => selected && isSame(n, selected))?.photo ?? null), mode === 'names' ? columnOf(time, photoColumns) : undefined);
    }
}

canvas.addEventListener('click', e => {
    const at = canvas.getBoundingClientRect();
    const { x, y } = photoView.toPhoto(e.clientX - at.left, e.clientY - at.top);
    if (mode === 'names') selectTime(timeNear(x, photoColumns));
    else select(nearest(notes.flatMap(n => (n.photo ? [{ place: n, x: n.photo.x, y: n.photo.y }] : [])), x, y));
});
$('e-wide').addEventListener('click', () => {
    isWide = !isWide;
    drawPhoto();
});

// ------------------------------------------------------------------ Changing

/** Runs a correction, then shows and saves the result. A returned place becomes the selected note. */
function change(action: () => unknown) {
    const result = action();
    if (result === false || result === null) {
        showTools();
        return false;
    }
    if (result && typeof result === 'object' && 'voice' in result) selected = result as Place;
    finishChange();
    return true;
}

function finishChange() {
    problems = score.problems();
    refresh();
    send({ type: 'changed', xml: score.toXml() });
}

const onNote = (id: string, action: (place: Place) => unknown) => $(id).addEventListener('click', () => selected && change(() => action(selected!)));

for (const button of buttons) {
    const { kind, alter } = button.dataset;
    if (kind) button.addEventListener('click', () => selected && change(() => score.changeLength(bar, selected!, { kind: kind as Length['kind'] })));
    if (alter) button.addEventListener('click', () => selected && change(() => score.setAlter(bar, selected!, Number(alter))));
}
onNote('e-up', p => score.movePitch(bar, p, 1));
onNote('e-down', p => score.movePitch(bar, p, -1));
onNote('e-dot', p => score.changeLength(bar, p, { dots: score.describe(bar, p)!.dots ? 0 : 1 }));
onNote('e-triplet', p => score.changeLength(bar, p, { isTriplet: !score.describe(bar, p)!.isTriplet }));
onNote('e-rest', p => score.toggleRest(bar, p));
onNote('e-chord', p => score.addToChord(bar, p));
onNote('e-add', p => score.addAfter(bar, p));
onNote('e-delete', p => score.deleteNote(bar, p));
$('e-tie').addEventListener('click', () => {
    if (selected && !change(() => score.toggleTie(bar, selected!))) hint('A tie needs the same note right after this one.');
});

let hintTimer = 0;
function hint(text: string) {
    const line = $('e-problem');
    line.hidden = false;
    line.firstElementChild!.textContent = text;
    $('e-fine').hidden = true;
    clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => {
        $('e-fine').hidden = false;
        showTools();
    }, 3000);
}

const step = (by: number) => {
    const order = inOrder();
    const at = order.findIndex(n => selected && isSame(n, selected));
    select(order[Math.max(0, Math.min(order.length - 1, at + by))] ?? null);
};
$('e-prev').addEventListener('click', () => step(-1));
$('e-next').addEventListener('click', () => step(1));

const travel = (action: 'undo' | 'redo') => () => {
    score[action]();
    finishChange();
};
$('e-undo').addEventListener('click', travel('undo'));
$('e-redo').addEventListener('click', travel('redo'));

// ---------------------------------------------------------------------- Bars

$('e-back').addEventListener('click', () => showBar(bar - 1));
$('e-forward').addEventListener('click', () => showBar(bar + 1));
seek.addEventListener('change', () => showBar(Number(seek.value)));
seek.addEventListener('input', () => {
    $('e-title').textContent = nameOf(Number(seek.value));
});
$('e-problems').addEventListener('click', () => {
    const all = [...problems.keys()];
    if (all.length) showBar(all.find(b => b > bar) ?? all[0]);
});
$('e-fine').addEventListener('click', () => change(() => score.markChecked(bar)));
function showMode(next: typeof mode) {
    mode = next;
    $('e-note-tools').hidden = mode !== 'notes';
    for (const [id, own, tools, label] of [['e-names', 'names', 'e-name-tools', 'Chords'], ['e-signs', 'signs', 'e-bar-tools', 'Clef, key…']] as const) {
        $(tools).hidden = mode !== own;
        $(id).setAttribute('aria-pressed', String(mode === own));
        $(id).textContent = mode === own ? 'Notes' : label;
    }
    showNameTools();
    // The tools differ in height.
    fitSheet();
    drawPhoto();
}
$('e-names').addEventListener('click', () => showMode(mode === 'names' ? 'notes' : 'names'));
$('e-signs').addEventListener('click', () => showMode(mode === 'signs' ? 'notes' : 'signs'));
$('e-flatter').addEventListener('click', () => change(() => score.setKey(bar, score.signs(bar).fifths - 1)));
$('e-sharper').addEventListener('click', () => change(() => score.setKey(bar, score.signs(bar).fifths + 1)));
for (const time of ['2/4', '3/4', '4/4', '2/2', '3/8', '6/8', '9/8', '12/8', '5/4', '6/4']) timeSelect.add(new Option(time));
timeSelect.addEventListener('change', () => {
    const [beats, beatType] = timeSelect.value.split('/').map(Number);
    change(() => score.setTime(bar, beats, beatType));
});
for (const side of ['start', 'end'] as const) {
    const box = $<HTMLInputElement>(`e-repeat-${side}`);
    box.addEventListener('change', () => change(() => score.setRepeat(bar, side, box.checked)));
}
$('e-insert').addEventListener('click', () =>
    change(() => {
        score.insertBar(bar);
        bar++;
        selected = null;
    })
);
$('e-remove').addEventListener('click', () => change(() => score.deleteBar(bar)));
$('e-close').addEventListener('click', () => send({ type: 'close' }));

// ----------------------------------------------------------------- Listening

listen.disabled = true;
api.playerReady.on(() => {
    listen.disabled = false;
});
api.playerStateChanged.on(e => {
    listen.textContent = e.state === alphaTab.synth.PlayerState.Playing ? 'Stop' : 'Listen';
});
listen.addEventListener('click', () => {
    if (api.playerState === alphaTab.synth.PlayerState.Playing) api.stop();
    else {
        api.tickPosition = 0;
        api.play();
    }
});
api.error.on(error => hint(`Something went wrong: ${error.message}`));

let resizeTimer = 0;
window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
        fitSheet();
        drawPhoto();
    }, 100);
});

Object.assign(window, { correction: { get score() { return score; }, get drawn() { return drawn; }, get notes() { return notes; }, get names() { return names; }, get time() { return time; }, api } });
loadButtonFont();
api.loadSoundFont(soundFont());
