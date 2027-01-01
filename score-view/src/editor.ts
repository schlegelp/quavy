/** The screen for correcting a score: one bar at a time, next to its photo. */
import * as alphaTab from '@coderline/alphatab';
import { applyLook, loadScore, makeSettings, musicFont, setStartTempo } from './alphatab';
import { type Length, QUARTER, restSign } from './bar';
import { handName } from './check';
import { type Gap, Correction, isSame, type NoteInfo, type Place, type Slot, type SlotPlace, type StaffPlace } from './correct';
import { isLyric, syllablesIn, type Word, wordText } from './lyrics';
import type { LookState, ToView } from './messages';
import { readInstrument } from './musicxml';
import { type ChordName, nameKinds, nameText, noChord, toneText, type Tone } from './names';
import { $, closest, send } from './page';
import { findOnPhoto, PhotoView, type Picture, type Region } from './photo';
import { makeSounds, volumeFor } from './sounds';

const stage = $('e-stage');
const sheet = $('e-sheet');
const scoreEl = $('e-score');
const mark = $('e-mark');
const before = $('e-before');
const after = $('e-after');
const canvas = $('e-photo').querySelector('canvas')!;
const listen = $<HTMLButtonElement>('e-listen');
const timeSelect = $<HTMLSelectElement>('e-time');
const seek = $<HTMLInputElement>('e-seek');
const buttons = [...$('e-note-tools').querySelectorAll('button')];

interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
}

let score: Correction;
let bar = 0;
let notes: NoteInfo[] = [];
/** Only in bars that don't add up. */
let gaps: Gap[] = [];
let selected: Place | null = null;
let mode: 'notes' | 'names' | 'words' | 'signs' = 'notes';
/** For the names of chords: the chosen time in the bar, and the times that can be chosen. */
let time = 0;
let times: number[] = [];
let names: { at: number; name: ChordName }[] = [];
/** For the lyrics: the staff, the notes of the bar that can have words, the chosen one, and the verse. */
let staff: StaffPlace = { part: 0, staff: 1 };
let slots: Slot[] = [];
let slot = 0;
let verse = 1;
let turns: (number | null)[] = [];
let problems = new Map<number, string>();
let region: Region | null = null;
let isWide = false;
let isUkulele = false;
/** True once the sounds for the whole piece have been loaded. */
let hasSounds = false;
/** The photo that was asked for last, with its picture once it has arrived. Only one is kept, because they are large. */
let photo: { page: number; picture: Picture | null } | null = null;
/** Where each note was drawn, before shrinking. */
let drawn: ({ place: NoteInfo } & Box)[] = [];
let scale = 1;
/** Where each time of the bar is, on the screen before shrinking and on the photo. The times are in the units of QUARTER. */
let [columns, photoColumns]: { at: number; x: number }[][] = [[], []];
let staffTop = 0;
/** From top to bottom. */
let staffTops: (StaffPlace & { y: number })[] = [];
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
const loadSounds = makeSounds(api);

export function openEditor(message: Extract<ToView, { type: 'correct' }>) {
    applyLook(settings, message.look.shown);
    api.updateSettings();
    score = new Correction(message.xml);
    isUkulele = readInstrument(message.xml) === 'ukulele';
    turns = message.turns;
    // As in the player, the chosen tempo is for the start of the piece, and later changes follow it.
    suggested = score.suggestedTempo(message.mark);
    if (message.tempo) api.playbackSpeed = message.tempo / loadBar(0).tempo;
    problems = score.problems();
    showBar(Math.max(0, Math.min(score.count - 1, message.bar)));
    $('message').textContent = '';
    // All at once, so that it need not happen again for each bar, but only after the first one is on the screen.
    hasSounds = false;
    setTimeout(() => {
        hasSounds = true;
        loadSounds(alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(message.xml), settings), isUkulele, true);
    }, 100);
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
    slot = 0;
    isWide = false;
    refresh();
}

const loadBar = (index: number) => {
    const model = loadScore(score.barXml(index), settings);
    setStartTempo(model, suggested);
    return model;
};

/** Draws everything again after moving to another bar or changing something. */
function refresh() {
    bar = Math.min(bar, score.count - 1);
    notes = score.notes(bar);
    gaps = score.gaps(bar);
    if (!selected || ![...notes, ...gaps].some(n => isSame(n, selected!))) selected = firstNote();
    names = score.names(bar);
    // The user may have chosen another staff that has notes here too.
    if (mode !== 'words') staff = score.staffForWords(bar);
    slots = score.slots(bar, staff);
    slot = Math.max(0, Math.min(slots.length - 1, slot));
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
    // A correction may need another one than those of the whole piece.
    if (hasSounds) loadSounds(model, isUkulele);
    api.renderScore(model, model.tracks.map(t => t.index));
    showTools();
    showPhotoArea();
    send({ type: 'bar', bar });
}

const inOrder = () => [...notes, ...gaps].sort((a, b) => a.part - b.part || a.staff - b.staff || a.start - b.start || Number(b.isGrace) - Number(a.isGrace) || (a.midi ?? 0) - (b.midi ?? 0));
/** An uncertain one if there is any, because that is what the user came for. */
const firstNote = (): Place | null => inOrder().find(n => n.isUncertain) ?? inOrder().find(n => !('length' in n)) ?? null;

function select(place: Place | null) {
    selected = place;
    showTools();
    if (place && gaps.some(g => isSame(g, place))) hint('Nothing was read here. Delete it, or choose what belongs here.');
    showMark();
    drawPhoto();
}

/** With the same numbers as in the player. */
function nameOf(bar: number): string {
    const numbers = score.numbers();
    return numbers[bar] ? `Bar ${numbers[bar]} of ${Math.max(...numbers)}` : 'Upbeat';
}

function showProblem() {
    const problem = problems.get(bar);
    $('e-problem').hidden = !problem;
    $('e-problem').firstElementChild!.textContent = problem ?? '';
    $('e-fine').hidden = false;
}

function showTools() {
    showProblem();
    const info = selected && score.describe(bar, selected);
    $('e-title').textContent = nameOf(bar);
    $('e-problems').hidden = !problems.size;
    $('e-problems').textContent = `${problems.size} to check ›`;
    $<HTMLButtonElement>('e-undo').disabled = !score.canUndo;
    $<HTMLButtonElement>('e-redo').disabled = !score.canRedo;
    $<HTMLButtonElement>('e-back').disabled = bar === 0;
    $<HTMLButtonElement>('e-forward').disabled = bar === score.count - 1;

    for (const button of buttons) {
        const { kind, alter } = button.dataset;
        button.disabled = !info || (info.isRest && (alter !== undefined || ['e-up', 'e-down', 'e-tie'].includes(button.id))) || (info.isGap && button.id === 'e-add');
        if (kind) button.classList.toggle('on', info?.kind === kind);
        if (alter) button.classList.toggle('on', !!info && !info.isRest && info.alter === Number(alter));
    }
    $('e-dot').classList.toggle('on', !!info?.dots);
    $('e-triplet').classList.toggle('on', !!info?.isTriplet);
    $('e-rest').classList.toggle('on', !!info?.isRest && !info.isGap);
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
    showWordTools();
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

/** "below" is a small text under the other one. */
function radio(text: string, label: string, isChosen: boolean, onPress: () => void, below?: string): HTMLButtonElement {
    const button = Object.assign(document.createElement('button'), { textContent: text, role: 'radio', ariaChecked: String(isChosen), ariaLabel: label });
    if (below) button.append(Object.assign(document.createElement('small'), { textContent: below }));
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
            return radio(own ? nameText(own) : '·', `Beat ${number}: ${own ? nameText(own) : 'nothing'}`, at === time, () => selectTime(at), number);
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
    return closest(times, at => Math.abs((columnOf(at, all) ?? 0) - x))!;
}

/** alphaTab does not tell where it drew names and words, so look for their texts. */
function textBoxes(isWanted: (text: string) => boolean): Box[] {
    const origin = scoreEl.getBoundingClientRect();
    return [...scoreEl.querySelectorAll('text')].flatMap(el => {
        if (!isWanted(el.textContent ?? '')) return [];
        const { left, top, width, height } = el.getBoundingClientRect();
        return [{ x: (left - origin.left) / scale, y: (top - origin.top) / scale, w: width / scale, h: height / scale }];
    });
}

/** Those of the top part come first. */
function nameBox(at: number): Box | null {
    const name = nameAt(at);
    const column = columnOf(at, columns);
    if (!name || column === null) return null;
    const found = textBoxes(text => text === nameText(name));
    return closest(found, box => Math.abs(box.x - column) + box.y / 10) ?? null;
}

// ---------------------------------------------------------------- Lyrics

const wordField = $<HTMLInputElement>('e-word');
const verseSelect = $<HTMLSelectElement>('e-verse');
const wordAt = (index: number) => slots[index]?.words.get(verse) ?? null;

function showWordTools() {
    if (mode !== 'words') return;
    const word = wordAt(slot);
    fill(
        'e-slots',
        slots.map((s, i) => {
            const text = wordText(wordAt(i));
            return radio(text || '·', `${s.step ? `Note ${s.step}` : 'Rest'}: ${text || 'nothing'}`, i === slot, () => selectSlot(i), s.step ?? 'rest');
        })
    );
    wordField.value = typed = wordText(word);
    wordField.placeholder = slots.length ? 'Type words' : 'No notes in this bar';
    wordField.disabled = !slots.length;
    const count = Math.max(score.verses, verse);
    // One more can be added, but not after an empty one.
    const last = count === score.verses ? count + 1 : count;
    verseSelect.replaceChildren(...Array.from({ length: last }, (_, i) => new Option(`Verse ${i + 1}`, String(i + 1))));
    verseSelect.value = String(verse);
    for (const id of ['e-words-earlier', 'e-words-later', 'e-remove-word']) $<HTMLButtonElement>(id).disabled = !word;
}

function selectSlot(index: number) {
    slot = index;
    showWordTools();
    showMark();
    drawPhoto();
}

function goToSlot(to: SlotPlace) {
    if (to.bar !== bar) showBar(to.bar);
    selectSlot(to.index);
}

/** What was in the field after the last change. */
let typed = '';
/** Left the field without going on, so this still has to be written. */
let unwritten: (SlotPlace & { words: Word[] }) | null = null;
let writeTimer = 0;

function writeUnwritten() {
    clearTimeout(writeTimer);
    const it = unwritten;
    unwritten = null;
    if (it) change(() => void score.setWords(it.bar, it.index, staff, verse, it.words));
}

/** Writes what is in the field if it is new, and goes on to the next note. */
function writeAndGoOn(isNew: boolean) {
    const words = syllablesIn(wordField.value, wordAt(slot));
    let to: SlotPlace = { bar, index: slot };
    if (isNew) change(() => void (to = score.setWords(bar, slot, staff, verse, words)));
    else to = score.nextSlot(to, staff, verse) ?? to;
    goToSlot(to);
    // What is typed next takes the place of a word that is there.
    wordField.select();
}

wordField.addEventListener('input', () => {
    const { value } = wordField;
    // As in other notation programs, a space or a hyphen goes on to the next note. Several words at once were pasted, or one was divided.
    const isEnd = /[\s-]$/;
    const isOnlyEnd = /^[\s-]+$/.test(value);
    const goesOn = isOnlyEnd || (isEnd.test(value) && !isEnd.test(typed) && value.length > typed.length) || syllablesIn(value).length > Math.max(1, syllablesIn(typed).length);
    // In place of the whole word, a space skips it. After the word was deleted, there is nothing left to keep.
    const isSkipped = isOnlyEnd && typed === wordText(wordAt(slot));
    typed = value;
    if (goesOn) writeAndGoOn(!isSkipped);
});
wordField.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    writeAndGoOn(wordField.value !== wordText(wordAt(slot)));
});
const showTyping = (isTyping: boolean) => {
    $('editor').classList.toggle('typing', isTyping);
    fitSheet();
    drawPhoto();
};
let typingTimer = 0;
wordField.addEventListener('focus', () => {
    clearTimeout(typingTimer);
    showTyping(true);
});
wordField.addEventListener('blur', () => {
    // The tools must not move away below the finger that taps one of them.
    typingTimer = window.setTimeout(() => showTyping(false), 250);
    if (wordField.value.trim() === wordText(wordAt(slot))) return;
    unwritten = { bar, index: slot, words: syllablesIn(wordField.value, wordAt(slot)) };
    writeTimer = window.setTimeout(writeUnwritten, 300);
});
// Before anything else that the tap does.
document.addEventListener('click', writeUnwritten, true);
verseSelect.addEventListener('change', () => {
    verse = Number(verseSelect.value);
    selectSlot(slot);
});
for (const [id, by] of [['e-words-earlier', -1], ['e-words-later', 1]] as const) {
    $(id).addEventListener('click', () => {
        let to: SlotPlace | null = null;
        if (change(() => (to = score.moveWords(bar, slot, staff, verse, by)))) goToSlot(to!);
        else hint(by < 0 ? 'The note before has a word already, or there is none.' : 'There is no free note in this bar or the next.');
    });
}
$('e-remove-word').addEventListener('click', () => change(() => void score.setWords(bar, slot, staff, verse, [])));

/** Where the word of a note was drawn. */
function wordBox(index: number): Box | null {
    const found = slots[index];
    const column = found && columnOf(found.start, columns);
    if (!found?.words.has(verse) || column === null) return null;
    const distance = (box: Box) => Math.abs(middleOf(box) - column);
    const box = closest(wordLines(staff)[verse - 1] ?? [], distance);
    return box && distance(box) < box.w / 2 + 12 ? box : null;
}

const middleOf = (box: Box) => box.x + box.w / 2;

/** The staff at this height, or the one above it. */
const staffAt = (y: number): StaffPlace => staffTops.findLast(s => s.y <= y) ?? staffTops[0] ?? staff;
const isStaff = (a: StaffPlace, b: StaffPlace) => a.part === b.part && a.staff === b.staff;

/** The words drawn below a staff, by verse. Notes without a word have an empty one. */
function wordLines(of: StaffPlace): Box[][] {
    const lines: Box[][] = [];
    for (const box of textBoxes(isLyric).filter(b => isStaff(staffAt(b.y), of)).sort((a, b) => a.y - b.y)) {
        if (lines.length && box.y - lines.at(-1)![0].y < box.h / 2) lines.at(-1)!.push(box);
        else lines.push([box]);
    }
    return lines;
}

const boxesNear = (boxes: Box[], x: number, y: number) => boxes.filter(b => x > b.x - 4 && x < b.x + b.w + 4 && y > b.y - 2 && y < b.y + b.h + 2);
const wordNear = (x: number, y: number) => closest(boxesNear(textBoxes(isLyric), x, y), b => Math.abs(middleOf(b) - x));

// ------------------------------------------------------- Notes on the screen

api.postRenderFinished.on(() => {
    const systems = api.boundsLookup?.staffSystems ?? [];
    drawn = systems.length ? matchNotes(systems) : [];
    const staves = systems[0]?.bars[0]?.bars ?? [];
    const box = staves[0]?.visualBounds;
    staffTop = box?.y ?? 0;
    staffTops = staves.map(({ bar: { staff }, visualBounds: { y } }) => ({ part: staff.track.index, staff: staff.index + 1, y }));
    const beats = staves.flatMap(b => b.beats).filter(b => b.beat.graceType === 0 && !b.beat.isEmpty && !b.beat.isFullBarRest);
    columns = box ? inColumns(beats.map(b => ({ at: (b.beat.displayStart * QUARTER) / 960, x: b.onNotesX })), { left: box.x + 16, right: box.x + box.w }) : [];
    drawGaps(box?.h ?? 0);
    fitSheet();
});

/** Where the signs for rests were drawn. Those that only carry the names of chords are transparent. */
function restSigns(): { x: number; y: number }[] {
    return [...scoreEl.querySelectorAll('g > text')].flatMap(el => {
        const isShown = !/,\s*0\)$/.test(el.getAttribute('fill') ?? '');
        const place = isShown && /^[\uE4E3-\uE4ED]$/.test(el.textContent ?? '') && /translate\(([-\d.]+)[ ,]+([-\d.]+)/.exec(el.parentElement!.getAttribute('transform') ?? '');
        return place ? [{ x: Number(place[1]), y: Number(place[2]) }] : [];
    });
}

/** Finds where alphaTab drew each of our notes, by staff, time and pitch. */
function matchNotes(systems: alphaTab.rendering.StaffSystemBounds[]): typeof drawn {
    const beats = systems.flatMap(s => s.bars).flatMap(b => b.bars).flatMap(b => b.beats);
    const used = new Set<unknown>();
    const rests = restSigns();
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
                // alphaTab only tells where the staff is. A rest can stand above or below it.
                const middle = y + h / 2;
                const own = closest(rests.filter(r => !used.has(r) && Math.abs(r.x - bounds.onNotesX) < 12 && Math.abs(r.y - middle) < h * 1.2), r => Math.abs(r.y - middle));
                if (own) used.add(own);
                return [{ place: note, x: Math.min(x, bounds.onNotesX - 6), y: (own?.y ?? middle) - h * 0.3, w: Math.max(w, 16), h: h * 0.6 }];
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

/** Draws a grey rest into each gap, in a free place near the middle of its staff. */
function drawGaps(staffHeight: number) {
    const layer = $('e-gaps');
    layer.replaceChildren();
    const space = staffHeight / 4;
    for (const gap of gaps) {
        const top = staffTops.find(s => isStaff(s, gap))?.y;
        const x = columnOf(gap.start, columns);
        if (top === undefined || x === null) continue;
        const boxes = [0, -2, 2, -4, 4, -6, 6].map(by => ({ x: x - space, y: top + (0.5 + by) * space, w: 2 * space, h: 3 * space }));
        const isFree = (a: Box) => !drawn.some(b => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h);
        const found = { place: gap, ...(boxes.find(isFree) ?? boxes[0]) };
        drawn.push(found);
        const { kind, dots } = gap.length;
        const sign = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        sign.textContent = String.fromCharCode(restSign(kind)) + (dots ? '\uE1E7' : '');
        sign.setAttribute('x', String(found.x + space / 2));
        sign.setAttribute('y', String(found.y + found.h / 2));
        sign.setAttribute('font-size', String(staffHeight));
        layer.append(sign);
    }
}

/** Scales the bar to fill the space. A crowded bar stays readable and scrolls instead. */
function fitSheet() {
    const surface = scoreEl.querySelector<HTMLElement>('.at-surface');
    if (!surface) return;
    const [width, height] = [surface.offsetWidth, surface.offsetHeight];
    scale = Math.max(0.55, Math.min(1.5, stage.clientWidth / width, stage.clientHeight / height));
    scoreEl.style.width = `${width}px`;
    scoreEl.style.transform = `scale(${scale})`;
    $('e-gaps').setAttribute('viewBox', `0 0 ${width} ${height}`);
    sheet.style.width = `${width * scale}px`;
    sheet.style.height = `${height * scale}px`;
    showMark();
    showMore();
}

/** Arrows at the edges behind which the bar goes on. */
function showMore() {
    const { scrollLeft, scrollWidth, clientWidth } = stage;
    // Less than this is only the space around the notes.
    before.hidden = scrollLeft < 8;
    after.hidden = scrollWidth - clientWidth - scrollLeft < 8;
}

stage.addEventListener('scroll', showMore, { passive: true });
const arrows = [[before, -1], [after, 1]] as const;
const showNext = (way: number) => stage.scrollBy({ left: way * 0.7 * stage.clientWidth, behavior: 'smooth' });
// Only screen readers and keyboards reach the arrows themselves.
for (const [arrow, way] of arrows) arrow.addEventListener('click', () => showNext(way));

/** Puts a box around something that was drawn. */
function surround(box: HTMLElement, { x, y, w, h }: Box, pad: number) {
    Object.assign(box.style, { left: `${x * scale - pad}px`, top: `${y * scale - pad}px`, width: `${w * scale + 2 * pad}px`, height: `${h * scale + 2 * pad}px` });
}

/** Dashed boxes around the notes that the engine was not sure of. */
function showUncertain() {
    const boxes = mode === 'names' || mode === 'words' ? [] : drawn.filter(d => d.place.isUncertain);
    $('e-uncertain').replaceChildren(
        ...boxes.map(note => {
            const box = document.createElement('div');
            surround(box, note, 7);
            return box;
        })
    );
}

function showMark() {
    showUncertain();
    const text = mode === 'names' ? nameBox(time) : mode === 'words' ? wordBox(slot) : null;
    const column = columnOf(time, columns) ?? 0;
    const place = mode === 'words' ? slots[slot] : selected;
    const found = text ?? (mode === 'names' ? { x: column - 4, y: Math.max(4, staffTop - 34), w: 20, h: 24 } : place && drawn.find(d => isSame(d.place, place)));
    mark.hidden = !found;
    mark.classList.toggle('empty', (mode === 'names' || mode === 'words') && !text);
    if (!found) return;
    surround(mark, found, 4);
    mark.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

const arrowAt = ({ clientX }: MouseEvent) =>
    arrows.find(([arrow]) => {
        // Nothing has a width while it is hidden.
        const { left, right } = arrow.getBoundingClientRect();
        return clientX >= left && clientX < right;
    });

// The field for a word keeps the keyboard. Without it, the bar would be drawn again and go back to the word.
stage.addEventListener('mousedown', e => {
    if (arrowAt(e)) e.preventDefault();
});
stage.addEventListener('click', e => {
    const tapped = arrowAt(e);
    if (tapped) return showNext(tapped[1]);
    const at = sheet.getBoundingClientRect();
    const [x, y] = [(e.clientX - at.left) / scale, (e.clientY - at.top) / scale];
    const near = drawn.filter(d => Math.abs(d.x + d.w / 2 - x) < 24).map(d => d.y);
    // Above the staff, and above any high notes there.
    const isAbove = y < Math.min(staffTop, ...near) - 8;
    const isName = boxesNear(textBoxes(text => names.some(n => nameText(n.name) === text)), x, y).length > 0;
    // An empty place only counts while names are corrected. Otherwise a tap there would come as a surprise.
    if (isName && mode !== 'names') showMode('names');
    else if (mode !== 'words' && wordNear(x, y)) showMode('words');
    else if (mode === 'names' && !isAbove && !isName) showMode('notes');
    if (mode === 'names') selectTime(timeNear(x, columns));
    else if (mode === 'words') selectWord(x, y);
    else select(nearest(drawn.map(d => ({ place: d.place, x: d.x + d.w / 2, y: d.y + d.h / 2 })), x, y));
});

/** The word that was tapped, or the note. A tap at another staff goes over to that one. */
function selectWord(x: number, y: number) {
    const note = drawn.find(d => Math.hypot(d.x + d.w / 2 - x, d.y + d.h / 2 - y) < 16)?.place;
    const word = wordNear(x, y);
    const to = word ? staffAt(word.y) : note;
    if (to && !isStaff(to, staff)) {
        staff = { part: to.part, staff: to.staff };
        slots = score.slots(bar, staff);
    }
    // A long word reaches below the notes next to its own.
    const index = slotNear(word ? middleOf(word) : x, columns);
    if (word) verse = 1 + wordLines(staff).findIndex(line => line.some(b => b.y === word.y));
    selectSlot(index);
}

function slotNear(x: number, all: typeof columns): number {
    return closest([...slots.keys()], i => Math.abs((columnOf(slots[i].start, all) ?? 0) - x)) ?? 0;
}

function nearest(all: { place: Place; x: number; y: number }[], x: number, y: number): Place | null {
    return closest(all, p => Math.hypot(p.x - x, p.y - y))?.place ?? selected;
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
        const at = mode === 'names' ? time : mode === 'words' ? slots[slot]?.start : undefined;
        const column = at === undefined ? undefined : { x: columnOf(at, photoColumns), side: mode === 'names' ? ('above' as const) : ('below' as const) };
        const uncertain = column ? [] : notes.flatMap(n => (n.isUncertain && n.photo ? [n.photo] : []));
        photoView.draw(picture, region!, isWide, column ? null : (notes.find(n => selected && isSame(n, selected))?.photo ?? null), uncertain, column);
    }
}

canvas.addEventListener('click', e => {
    const at = canvas.getBoundingClientRect();
    const { x, y } = photoView.toPhoto(e.clientX - at.left, e.clientY - at.top);
    if (mode === 'names') selectTime(timeNear(x, photoColumns));
    else if (mode === 'words') selectSlot(slotNear(x, photoColumns));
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
    hintTimer = window.setTimeout(showProblem, 3000);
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

/** What can be corrected besides the notes: the button, the mode, its tools and the text of the button. */
const otherModes = [
    ['e-names', 'names', 'e-name-tools', 'Chords'],
    ['e-words', 'words', 'e-word-tools', 'Lyrics'],
    ['e-signs', 'signs', 'e-bar-tools', 'Clef…']
] as const;
function showMode(next: typeof mode) {
    mode = next;
    $('e-note-tools').hidden = mode !== 'notes';
    for (const [id, own, tools, label] of otherModes) {
        $(tools).hidden = mode !== own;
        $(id).setAttribute('aria-pressed', String(mode === own));
        $(id).textContent = mode === own ? 'Notes' : label;
    }
    showNameTools();
    showWordTools();
    // The tools differ in height.
    fitSheet();
    drawPhoto();
}
for (const [id, own] of otherModes) $(id).addEventListener('click', () => showMode(mode === own ? 'notes' : own));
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

const applyVolume = () => api.score && api.changeTrackVolume(api.score.tracks, volumeFor(api.score.tracks));
listen.disabled = true;
api.playerReady.on(() => {
    listen.disabled = false;
    // Right after this, alphaTab sets the volume of each part itself.
    queueMicrotask(applyVolume);
});
api.playerStateChanged.on(e => {
    listen.textContent = e.state === alphaTab.synth.PlayerState.Playing ? 'Stop' : 'Listen';
});
listen.addEventListener('click', () => {
    if (api.playerState === alphaTab.synth.PlayerState.Playing) api.stop();
    else {
        api.tickPosition = 0;
        applyVolume();
        api.play();
    }
});
api.error.on(error => hint(`Something went wrong: ${error.message}`));

let resizeTimer = 0;
let height = window.innerHeight;
window.addEventListener('resize', () => {
    // Android can close the keyboard without telling the field.
    if (window.innerHeight > height + 100) wordField.blur();
    height = window.innerHeight;
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
        fitSheet();
        drawPhoto();
    }, 100);
});

Object.assign(window, { correction: { get score() { return score; }, get drawn() { return drawn; }, get notes() { return notes; }, get names() { return names; }, get time() { return time; }, get slots() { return slots; }, get slot() { return slot; }, get verse() { return verse; }, api } });
void musicFont();
