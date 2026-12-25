/**
 * Arranges music for piano, or for several instruments, for one guitar or ukulele. The
 * melody and the bass come first. Whatever else fits under one hand fills the
 * space between them.
 */
import { alterOf, barLength, beamAgain, closestLength, type Event, type Extra, firstStaff, handOver, hasTie, insert, isRest, lineOf, midiOf, midiOfLine, put, QUARTER, readBar, remove, removeNotation, setLength, setPitch, silence, steps, type Voice, writeBar } from './bar';
import { chordsOf, moveChord } from './chords';
import { findPositions, handFor, LAST_FRET, type Times } from './fingering';
import type { Arrangement, Key, StringInstrument, Strumming, Version } from './messages';
import { parseScore, writeScore } from './score';
import { beamBeatIn, fifthsIn, readTime, semitonesIn, type State, stateAfter, stateAtStart, writeSign } from './signs';
import { instruments, setProgram } from './strings';
import { addStrumming, effortOf } from './strum';
import { suggestTempo } from './tempo';
import { all, child, children, make, textOf } from './xml';

/** What the music is arranged for. */
interface Target {
    name: string;
    tuning: number[];
    program: number;
    lowest: number;
    highest: number;
    /** With as many open strings as possible: the numbers of flats (below zero) and sharps from which to which a key is easy. */
    easyKeys: Record<'major' | 'minor', [number, number]>;
    /** A small 8 below the clef tells that the notes sound an octave lower than on a piano. */
    hasLowClef: boolean;
    /** Results of handFor(), by the notes. */
    hands: Map<string, number | null>;
}

function target(instrument: StringInstrument, frets: number, rest: Pick<Target, 'name' | 'easyKeys' | 'hasLowClef'>): Target {
    const { tuning, program } = instruments[instrument];
    return { ...rest, tuning, program, lowest: Math.min(...tuning), highest: Math.max(...tuning) + frets, hands: new Map() };
}

const targets: Record<StringInstrument, Target> = {
    // C, G, D, A and E major; D, A and E minor.
    guitar: target('guitar', LAST_FRET, { name: 'Guitar', easyKeys: { major: [0, 4], minor: [-1, 1] }, hasLowClef: true }),
    // F, C, G, D and A major; G, D, A and E minor. Small ones have only 12 frets.
    ukulele: target('ukulele', 12, { name: 'Ukulele', easyKeys: { major: [-1, 3], minor: [-2, 1] }, hasLowClef: false })
};

// ----------------------------------------------------------- Taking apart

/** The voices of one bar, from all staves. */
interface Bar {
    /** Has the melody on top. */
    upper: Voice | null;
    /** Has the bass at the bottom. */
    lower: Voice | null;
    /** What fits into neither of them, because it has a rhythm of its own. */
    others: Voice[];
    fifths: number;
    time: { beats: number; beatType: number };
    /** How far beams reach. */
    beamBeat: number;
    length: number;
}

const voicesOf = (bar: Bar): Voice[] => [bar.upper, bar.lower, ...bar.others].flatMap(v => v ?? []);

const sounding = (event: Event) => event.notes.filter(n => !isRest(n));
const byPitch = (a: Element, b: Element) => midiOf(a)! - midiOf(b)!;

function meanPitch(voice: Voice): number {
    const notes = voice.events.flatMap(sounding).map(n => midiOf(n)!);
    return notes.reduce((sum, n) => sum + n, 0) / notes.length;
}

/** Moves notes into an event with the same start. Those that sound longer stay behind, and so do tied ones unless they fit exactly. */
function mergeInto(target: Voice, from: Voice, sameLength: boolean) {
    for (const event of from.events) {
        const notes = sounding(event);
        if (!notes.length || event.isGrace) continue;
        const isFree = !sameLength && !notes.some(n => hasTie(n, 'start') || hasTie(n, 'stop'));
        const twin = target.events.find(e => !e.isGrace && e.start === event.start && e.notes.length && (e.length === event.length || (isFree && e.length > event.length)));
        if (!twin) continue;
        const known = sounding(twin).map(midiOf);
        // Only the rhythm of the event counts now.
        for (const note of notes) copyLength(twin.notes[0], note);
        twin.notes = [...sounding(twin), ...notes.filter(n => !known.includes(midiOf(n)))];
        event.notes = [];
    }
}

/** Where the melody is silent, another voice of the same hand goes on with it. */
function fillRests(target: Voice, from: Voice) {
    for (const event of from.events) {
        if (!sounding(event).length || event.isGrace) continue;
        const end = event.start + event.length;
        const rests = target.events.filter(e => !e.isGrace && !sounding(e).length && e.start >= event.start && e.start + e.length <= end);
        if (rests.reduce((sum, e) => sum + e.length, 0) !== event.length) continue;
        target.events.splice(target.events.indexOf(rests[0]), rests.length, { ...event });
        event.notes = [];
    }
}

function copyLength(from: Element, to: Element) {
    remove(to, 'duration', 'type', 'dot', 'time-modification');
    for (const name of ['duration', 'type', 'dot', 'time-modification']) for (const el of children(from, name)) insert(to, el.cloneNode(true) as Element);
}

/** "staves" has the number of staves in each part. */
function takeApart(measures: Element[], staves: number[], state: State): Bar {
    const count = staves.reduce((sum, n) => sum + n, 0);
    const voices = measures.flatMap((measure, p) => {
        const before = staves.slice(0, p).reduce((sum, n) => sum + n, 0);
        return readBar(measure).voices.map(voice => ({ voice, staff: before + Math.min(staves[p], firstStaff(voice)) }));
    });
    const length = barLength({ voices: voices.map(v => v.voice), extras: [] });
    const playing = voices.filter(({ voice }) => voice.events.some(e => sounding(e).length));
    const on = (staff: number) => playing.filter(v => v.staff === staff).map(v => v.voice);
    const staffs = playing.map(v => v.staff);
    // While a singer rests, the right hand of the piano has the melody. The left hand never does, so that its low notes stay together.
    const highest = count === 1 ? 1 : Math.min(...staffs.filter(s => s < count));
    const lowest = Math.max(...staffs.filter(s => s > highest || count === 1 || highest === Infinity), 0);
    // A melody can also begin in the left hand, above another voice.
    const isAbove = highest === Infinity && on(lowest).length > 1;
    const upper = on(isAbove ? lowest : highest).sort((a, b) => meanPitch(b) - meanPitch(a))[0] ?? null;
    const lower = on(lowest).filter(v => v !== upper).sort((a, b) => meanPitch(a) - meanPitch(b))[0] ?? null;
    const others = playing.map(v => v.voice).filter(v => v !== upper && v !== lower);
    for (const voice of others) {
        if (upper && on(highest).includes(voice)) fillRests(upper, voice);
        if (upper) mergeInto(upper, voice, true);
        if (lower) mergeInto(lower, voice, false);
        // It has a place of its own only for notes. Rests would just fill the page.
        for (const event of voice.events) if (!sounding(event).length || event.isGrace) event.notes = [];
    }
    return { upper, lower, others: others.filter(v => v.events.some(e => e.notes.length)), fifths: fifthsIn(state), time: readTime(state), beamBeat: beamBeatIn(state), length };
}

// ------------------------------------------------------------ Simple version

/** Leaves only the top notes of the upper voice there. */
function keepMelody(bar: Bar) {
    bar.others = [];
    for (const event of bar.upper?.events ?? []) {
        const top = sounding(event).sort(byPitch).at(-1);
        if (!top) continue;
        if (top !== event.notes[0]) handOver(event.notes[0], top);
        event.notes = [top];
    }
}

/** Keeps the melody, and turns broken chords and chords into single bass notes. */
function simplify(bar: Bar) {
    keepMelody(bar);
    if (!bar.lower) return;
    const { beats, beatType } = bar.time;
    // Two beats in 6/8.
    const inBeat = beatType >= 8 && beats % 3 === 0 ? 3 : 1;
    const beat = ((QUARTER * 4) / beatType) * inBeat;
    const count = beats / inBeat;
    const played = bar.lower.events.filter(e => !e.isGrace && sounding(e).length);
    if (!played.length) return;
    const melody = bar.upper?.events.filter(e => sounding(e).length) ?? [];

    const kept: { start: number; length: number; note: Element }[] = [];
    for (let start = 0; start < bar.length; start += beat) {
        const within = played.filter(e => e.start >= start && e.start < start + beat);
        const lowest = within.map(e => ({ start: e.start, length: e.length, note: sounding(e).sort(byPitch)[0] })).filter(({ start, note }) => !start || !hasTie(note, 'stop'));
        if (!lowest.length) continue;
        // Without a melody, these notes are the music.
        if (!melody.some(e => e.start < start + beat && e.start + e.length > start)) {
            kept.push(...lowest);
            continue;
        }
        const deepest = lowest.reduce((a, b) => (midiOf(b.note)! < midiOf(a.note)! ? b : a));
        const isStrong = start === 0 || (count % 2 === 0 && start === (count / 2) * beat);
        const isChord = within.length > 1 || sounding(within[0]).length > 1;
        const before = kept.at(-1);
        if (!isStrong && isChord && before && midiOf(deepest.note)! >= midiOf(before.note)! + 3) continue;
        kept.push(deepest);
    }

    const [model] = played[0].notes;
    const events: Event[] = [];
    let now = 0;
    for (const [i, { start, length, note }] of kept.entries()) {
        const next = kept[i + 1]?.start ?? bar.length;
        const end = Math.max(...played.filter(e => e.start < next).map(e => e.start + e.length));
        events.push(...silence(now, start, model));
        const copy = make(model, 'note');
        setPitch(copy, lineOf(note)!, alterOf(note));
        const event: Event = { start, length: 0, notes: [copy], isGrace: false };
        const wanted = Math.min(next, end) - start;
        if (wanted === length) {
            // Such as in a triplet.
            copyLength(note, copy);
            event.length = length;
        }
        // The rest of a length that cannot be written as one note is silent.
        else setLength(event, closestLength(wanted));
        events.push(event);
        now = start + event.length;
    }
    events.push(...silence(now, bar.length, model));
    bar.lower = { name: bar.lower.name, events };
    beamAgain(bar.lower, bar.beamBeat);
}

// ------------------------------------------------------- Choosing the notes

/** As handFor(), whatever the order of the notes. */
function handOn({ tuning, hands }: Target, notes: number[]): number | null {
    const sorted = [...new Set(notes)].sort((a, b) => a - b);
    const name = sorted.join();
    let result = hands.get(name);
    if (result === undefined) hands.set(name, (result = handFor(sorted, tuning)));
    return result;
}
/** Up to this fret, chords are comfortable. */
const COMFORTABLE = 7;

interface Note {
    note: Element;
    midi: number;
    role: 'melody' | 'bass' | 'inner';
    isLower: boolean;
    length: number;
    /** Tied to the note before, or to the one after. */
    isTiedBack: boolean;
    isTiedOn: boolean;
}

/** The notes of a bar, read once, because many keys are tried on them. */
interface Reading {
    graces: { note: Element; midi: number }[];
    /** Of the left hand. */
    lowest: number;
    length: number;
    moments: { start: number; notes: Note[] }[];
}

function readNotes(bar: Bar): Reading {
    const graces: Reading['graces'] = [];
    const moments = new Map<number, Note[]>();
    let lowest = Infinity;
    for (const voice of voicesOf(bar)) {
        for (const event of voice.events) {
            const notes = sounding(event).map(note => ({ note, midi: midiOf(note)! })).sort((a, b) => a.midi - b.midi);
            if (!notes.length) continue;
            if (voice === bar.lower) lowest = Math.min(lowest, notes[0].midi);
            if (event.isGrace) {
                // Of these, only the melody can stay.
                if (voice === bar.upper) graces.push(notes.at(-1)!);
                continue;
            }
            if (!moments.has(event.start)) moments.set(event.start, []);
            for (const [i, { note, midi }] of notes.entries()) {
                const role = voice === bar.upper && i === notes.length - 1 ? 'melody' : voice === bar.lower && i === 0 ? 'bass' : 'inner';
                moments.get(event.start)!.push({ note, midi, role, isLower: voice === bar.lower, length: event.length, isTiedBack: hasTie(note, 'stop'), isTiedOn: hasTie(note, 'start') });
            }
        }
    }
    return { graces, lowest, length: bar.length, moments: [...moments].map(([start, notes]) => ({ start, notes })).sort((a, b) => a.start - b.start) };
}

/** A note that goes on from an earlier moment. */
interface Held {
    pitch: number;
    end: number;
    isMelody: boolean;
}

interface Result {
    /** What each note becomes. Those that are left out are missing. */
    pitches: Map<Element, number>;
    /** Shares from 0 to 1. */
    melody: number;
    bass: number;
    all: number;
    /** The notes that begin together, as they are played. */
    groups: number[][];
    times: Times[];
}

/** Finds a pitch for the notes that stay, moved by some semitones. */
function choose(bars: Reading[], semitones: number, target: Target): Result {
    const { lowest, highest } = target;
    const hand = (notes: number[]) => handOn(target, notes);
    const count = { melody: 0, bass: 0, all: 0, melodyKept: 0, bassKept: 0 };
    const pitches = new Map<Element, number>();
    const groups: number[][] = [];
    const times: Times[] = [];
    let barStart = 0;
    /** By the pitch in the original: what became of notes that go on. */
    let tied = new Map<number, number | null>();
    for (const bar of bars) {
        let held: Held[] = [];
        for (const { note, midi } of bar.graces) {
            const pitch = midi + semitones;
            if (pitch >= lowest && pitch <= highest) pitches.set(note, pitch);
        }
        // Notes that are too low move up together with the rest of the left hand, so that broken chords keep their shape.
        const up = Math.max(0, Math.ceil((lowest - bar.lowest - semitones) / 12) * 12);
        // But not above the melody, also while that is silent.
        const top = Math.max(...bar.moments.flatMap(m => m.notes).filter(n => n.role === 'melody').map(n => n.midi)) + semitones;
        const mayBe = (pitch: number, from: number) => pitch <= from + semitones || top === -Infinity || pitch <= top;
        const goesOn = new Map<number, number | null>();
        for (const { start, notes } of bar.moments) {
            held = held.filter(h => h.end > start);
            const chosen: number[] = [];
            const ends: number[] = [];
            const finish = ({ note, midi, length, role, isTiedOn }: Note, pitch: number | null) => {
                if (isTiedOn) goesOn.set(midi, pitch);
                if (pitch === null) return;
                pitches.set(note, pitch);
                chosen.push(pitch);
                ends.push(barStart + start + length);
                if (role !== 'inner') held.push({ pitch, end: start + length, isMelody: role === 'melody' });
            };
            const waiting = notes.filter(note => {
                // What was left out stays out.
                const before = [goesOn, ...(start === 0 ? [tied] : [])].find(t => t.has(note.midi));
                if (!note.isTiedBack || !before) return true;
                finish(note, before.get(note.midi)!);
                return false;
            });
            count.all += notes.length;
            for (const note of waiting.filter(n => n.role === 'melody')) {
                let pitch = note.midi + semitones;
                while (pitch > highest) pitch -= 12;
                while (pitch < lowest) pitch += 12;
                count.melody++;
                count.melodyKept += pitch === note.midi + semitones ? 1 : 0;
                finish(note, pitch);
            }
            const melodies = held.filter(h => h.isMelody).map(h => h.pitch);
            const melody = melodies.length ? Math.max(...melodies) : highest + 1;
            /** Tries other octaves too. Without "isNeeded", it must not get in the way of long notes, or move the hand far up. */
            const place = ({ midi, isLower }: Note, isNeeded: boolean, above = lowest - 1) => {
                const options = [0, 12, -12, 24].map(o => midi + semitones + (isLower ? up : 0) + o).filter(p => p > above && p < melody && mayBe(p, midi) && !chosen.includes(p));
                if (!options.length) return null;
                const long = held.map(h => h.pitch);
                const limit = isNeeded ? LAST_FRET : Math.max(COMFORTABLE, hand([...chosen, ...long]) ?? 0);
                return options.find(p => (hand([...chosen, ...long, p]) ?? Infinity) <= limit) ?? (isNeeded ? options.find(p => hand([...chosen, p]) !== null) : undefined) ?? null;
            };
            for (const note of waiting.filter(n => n.role === 'bass')) {
                held = held.filter(h => h.isMelody || chosen.includes(h.pitch));
                const pitch = place(note, true);
                count.bass++;
                count.bassKept += pitch === null ? 0 : 1;
                finish(note, pitch);
            }
            const bass = Math.min(...held.filter(h => !h.isMelody).map(h => h.pitch), highest);
            const inner = waiting.filter(n => n.role === 'inner').sort((a, b) => b.midi - a.midi);
            for (const note of inner) finish(note, place(note, false, bass < highest ? bass : undefined));
            if (!chosen.length) continue;
            groups.push(chosen);
            times.push({ start: barStart + start, ends });
        }
        tied = goesOn;
        barStart += bar.length;
    }
    const share = (part: number, whole: number) => (whole ? part / whole : 1);
    return { pitches, melody: share(count.melodyKept, count.melody), bass: share(count.bassKept, count.bass), all: share(groups.flat().length, count.all), groups, times };
}

// ---------------------------------------------------------------------- Keys

/** Null if there is no telling. */
type Mode = 'major' | 'minor' | null;

/** With as few sharps or flats as possible. */
const moveKey = (fifths: number, semitones: number) => (semitones % 12 ? ((((fifths + 7 * semitones + 5) % 12) + 12) % 12) - 5 : fifths);

/** How well the piece lies on the instrument in a key. The numbers are percentages, weighed by how much they matter. */
function ease(bars: Reading[], semitones: number, target: Target): number {
    const { melody, bass, all, groups, times } = choose(bars, semitones, target);
    const frets = findPositions(groups, target.tuning, [], times).map(positions => positions.flatMap(p => (p ? [p.fret] : [])));
    const hands = frets.map(f => f.filter(Boolean)).flatMap(pressed => (pressed.length ? [Math.min(...pressed)] : []));
    const percent = (part: number, whole: number) => (100 * part) / Math.max(1, whole);
    const jumps = percent(hands.filter((h, i) => i > 0 && Math.abs(h - hands[i - 1]) > 5).length, hands.length);
    const high = percent(hands.filter(h => h > 7).length, hands.length);
    const notes = frets.flat();
    const open = percent(notes.filter(f => f === 0).length, notes.length);
    return 300 * melody + 200 * bass + 100 * all - jumps - 2 * high + open / 2;
}

/** Without knowing the mode, both should be easy. */
const isEasyKey = ({ easyKeys }: Target, fifths: number, mode: Mode) =>
    (['major', 'minor'] as const).every(m => (mode && mode !== m) || (fifths >= easyKeys[m][0] && fifths <= easyKeys[m][1]));
/** Another key has to be this much easier to be worth it. */
const WORTH_IT = 6;

/** The original key, and an easier one if there is one. In semitones from the original. */
function keysToPick(notes: Reading[], fifths: number, mode: Mode, target: Target): number[] {
    const original = best(notes, [0, 12, -12], target);
    if (isEasyKey(target, fifths, mode)) return [original.semitones];
    const other = best(notes, Array.from({ length: 23 }, (_, i) => i - 11).filter(s => isEasyKey(target, moveKey(fifths, s), mode)), target);
    return other.ease > original.ease + WORTH_IT ? [original.semitones, other.semitones] : [original.semitones];
}

/** The same for chords to strum. Of the melody, it only counts that it should not move far. "kept" stays a choice, whatever the chords are now. */
function keysToStrum({ chords }: Strumming, instrument: StringInstrument, kept: number | null): number[] {
    if (kept && kept % 12) return [0, ((((kept + 5) % 12) + 12) % 12) - 5];
    const efforts = Array.from({ length: 12 }, (_, i) => i - 5).map(semitones => ({ semitones, effort: effortOf(chords, instrument, semitones) + Math.abs(semitones) * 0.02 }));
    const other = efforts.reduce((a, b) => (b.effort < a.effort ? b : a));
    return efforts[5].effort > other.effort + WORTH_LEARNING ? [0, other.semitones] : [0];
}
/** A barre chord counts about 2 more than a simple one. */
const WORTH_LEARNING = 0.8;

const moveAll = (notes: Reading[], semitones: number) =>
    new Map(notes.flatMap(bar => [...bar.graces, ...bar.moments.flatMap(m => m.notes)]).map(({ note, midi }) => [note, midi + semitones]));

const best = (bars: Reading[], choices: number[], target: Target) =>
    choices.map(semitones => ({ semitones, ease: ease(bars, semitones, target) })).reduce((a, b) => (b.ease > a.ease ? b : a));

function keyName(fifths: number, mode: Mode): string {
    const tonic = (f: number) => `${'FCGDAEB'[(f + 1 + 14) % 7]}${f > 5 ? '♯' : f < -1 ? '♭' : ''}`;
    const major = `${tonic(fifths)} major`;
    const minor = `${tonic(fifths + 3)} minor`;
    return mode === null ? `${major} / ${minor}` : mode === 'minor' ? minor : major;
}

function findMode(bars: Element[][], last: Bar): Mode {
    const mode = all(bars[0][0], 'mode')[0]?.textContent?.trim();
    if (mode === 'minor' || mode === 'major') return mode;
    const notes = voicesOf(last).flatMap(v => v.events).flatMap(sounding);
    if (!notes.length) return null;
    // Most pieces end on their first step.
    const ending = Math.min(...notes.map(n => midiOf(n)!)) % 12;
    const major = (((last.fifths * 7) % 12) + 12) % 12;
    return ending === major ? 'major' : ending === (major + 9) % 12 ? 'minor' : null;
}

// ------------------------------------------------------- Putting together

/** Moves a pitch by an interval, so that the notes keep their names in the new key. */
function transpose(line: number, alter: number, fifths: number, semitones: number): { line: number; alter: number } {
    const change = moveKey(fifths, semitones) - fifths;
    const about = Math.round((semitones * 7) / 12);
    // One fifth is four steps up. Of all lines with that name, take the nearest.
    const lines = about + ((((4 * change - about + 3) % 7) + 7) % 7) - 3;
    return { line: line + lines, alter: midiOfLine(line) + alter + semitones - midiOfLine(line + lines) };
}

function setRest(note: Element) {
    for (const name of ['tied', 'slur', 'technical', 'articulations', 'ornaments', 'arpeggiate', 'fermata', 'dynamics']) removeNotation(note, name);
    remove(note, 'chord', 'pitch', 'tie', 'accidental', 'stem', 'notehead', 'beam', 'lyric');
    insert(note, make(note, 'rest'));
}

/** Leaves the chosen notes of an event. Returns whether it became a rest. */
function keepNotes(event: Event, pitches: Map<Element, number>, fifths: number, semitones: number): boolean {
    if (!sounding(event).length) return false;
    const [first] = event.notes;
    const kept = event.notes.filter(n => pitches.has(n)).sort((a, b) => pitches.get(b)! - pitches.get(a)!);
    if (!kept.length) {
        if (event.isGrace) event.notes = [];
        else {
            setRest(first);
            event.notes = [first];
        }
        return !event.isGrace;
    }
    if (kept[0] !== first) handOver(first, kept[0]);
    for (const [i, note] of kept.entries()) {
        const { line, alter } = transpose(lineOf(note)!, alterOf(note), fifths, semitones);
        // Notes that changed their octave are off by twelve.
        const octaves = Math.round((pitches.get(note)! - midiOf(note)! - semitones) / 12);
        setPitch(note, line + 7 * octaves, alter);
        remove(note, 'chord', 'accidental', 'stem', 'instrument');
        // Numbers for the fingers of a pianist.
        for (const technical of all(note, 'technical')) technical.remove();
        if (i) insert(note, make(note, 'chord'));
    }
    event.notes = kept;
    return false;
}

function moveChordName(harmony: Element, fifths: number, semitones: number) {
    for (const name of ['root', 'bass']) {
        const el = child(harmony, name);
        const step = el && steps.indexOf(textOf(el, `${name}-step`));
        if (!el || step === null || step < 0) continue;
        const moved = transpose(28 + step, Number(textOf(el, `${name}-alter`)) || 0, fifths, semitones);
        el.replaceChildren(make(el, `${name}-step`, steps[moved.line % 7]));
        if (moved.alter) el.append(make(el, `${name}-alter`, String(moved.alter)));
    }
    remove(harmony, 'staff', 'frame');
}

/** Signs that belong to the piano, or to a staff that is gone. */
function cleanSigns(measure: Element, fifths: number, semitones: number) {
    for (const attributes of all(measure, 'attributes')) {
        remove(attributes, 'staves', 'part-symbol', 'instruments', 'clef', 'staff-details', 'transpose', 'measure-style');
        for (const [i, key] of children(attributes, 'key').entries()) {
            if (i) key.remove();
            key.removeAttribute('number');
            remove(key, 'cancel');
            const el = child(key, 'fifths');
            if (el) el.textContent = String(moveKey(Number(el.textContent) || 0, semitones));
        }
        if (!attributes.children.length) attributes.remove();
    }
    for (const name of ['octave-shift', 'pedal', 'staff-divide']) for (const el of all(measure, name)) el.parentElement!.remove();
    for (const direction of children(measure, 'direction')) {
        if (!child(direction, 'direction-type') && !child(direction, 'sound')) direction.remove();
        // The standard asks for at least one.
        else if (!child(direction, 'direction-type')) direction.prepend(make(direction, 'direction-type', ''));
    }
    for (const harmony of children(measure, 'harmony')) moveChordName(harmony, fifths, semitones);
}

/** Both hands often have the same sign at the same time. */
function dropDoubleSigns(extras: Extra[]): Extra[] {
    const seen = new Set<string>();
    return extras.filter(({ at, node }) => {
        if ((node as Element).tagName !== 'direction') return true;
        remove(node as Element, 'staff', 'voice');
        const text = `${at} ${new XMLSerializer().serializeToString(node)}`;
        const isAgain = seen.has(text);
        seen.add(text);
        return !isAgain;
    });
}

const controls = ['tempo', 'dacapo', 'dalsegno', 'segno', 'coda', 'tocoda', 'fine'];

/** Repeats, jumps and speeds count for all parts, but may be written in only one of them. The others are about to go. */
function signsFromOthers(own: Extra[], others: Element[]): Extra[] {
    const isElement = (e: Extra) => e.node.nodeType === 1;
    const kindsOf = ({ at, node }: Extra) => {
        const el = node as Element;
        if (el.tagName === 'barline') return all(el, 'repeat').length || all(el, 'ending').length ? [`barline ${el.getAttribute('location') ?? 'right'}`] : [];
        const sounds = el.tagName === 'sound' ? [el] : all(el, 'sound');
        // The speed can change more than once in a bar.
        return controls.filter(name => sounds.some(s => s.hasAttribute(name))).map(name => (name === 'tempo' ? `${name} ${at}` : name));
    };
    const known = new Set(own.filter(isElement).flatMap(kindsOf));
    let result = [...own];
    for (const extra of others.flatMap(measure => readBar(measure).extras.filter(isElement))) {
        const kinds = kindsOf(extra);
        if (!kinds.length || kinds.some(k => known.has(k))) continue;
        for (const kind of kinds) known.add(kind);
        const side = (e: Extra) => isElement(e) && (e.node as Element).tagName === 'barline' && ((e.node as Element).getAttribute('location') ?? 'right');
        // A bar has only one line on each side.
        if (side(extra)) result = result.filter(e => side(e) !== side(extra));
        result.push({ at: extra.at, node: extra.node.cloneNode(true) });
    }
    return result;
}

function describePart(doc: Document, part: Element, { name, program }: Target) {
    const [list] = all(doc.documentElement, 'part-list');
    if (!list) return;
    const entry = make(list, 'score-part');
    entry.setAttribute('id', part.getAttribute('id') ?? 'P1');
    const instrument = make(entry, 'score-instrument');
    instrument.append(make(instrument, 'instrument-name', name));
    entry.append(make(entry, 'part-name', name), instrument);
    setProgram(entry, program);
    list.replaceChildren(entry);
}

/** The notes are in the file as they sound. */
function clefFor(parent: Element, { hasLowClef }: Pick<Target, 'hasLowClef'>): Element {
    const clef = make(parent, 'clef');
    clef.append(make(clef, 'sign', 'G'), make(clef, 'line', '2'));
    if (hasLowClef) clef.append(make(clef, 'clef-octave-change', '-1'));
    return clef;
}

/** "semitones" is null for the key that suits the instrument best. The two versions can lie in different octaves. "mark" is the speed mark printed on the page, for scans. "strumming" has what the user has chosen for chords to strum, in the original key. */
export function arrange(source: string, instrument: StringInstrument, version: Version, semitones: number | null, mark = '', strumming?: Strumming): Arrangement {
    const target = targets[instrument];
    const score = parseScore(source);
    const isPlayed = (part: Element) => all(part, 'pitch').length > 0;
    const used = score.parts.flatMap((part, p) => (isPlayed(part) ? [p] : []));
    if (!used.length) throw new Error('There are no notes to arrange.');
    const parts = used.map(p => score.bars[p]);
    const staves = parts.map(measures => Math.max(1, ...measures.flatMap(m => all(m, 'staff')).map(s => Number(s.textContent) || 1)));

    // With fewer notes, the guess would be another one.
    const tempo = suggestTempo(score.bars, mark);
    // Instruments that sound higher or lower than written.
    for (const measures of parts) soundAsWritten(measures);
    // Before the notes change.
    const strummed = version === 'strum' && (strumming ?? { pattern: 'folk', chords: chordsOf(parts) });
    let state: State = new Map();
    const bars = parts[0].map((first, i) => {
        const now = new Map([...state, ...stateAtStart(first)]);
        state = stateAfter(state, first);
        const bar = takeApart(parts.map(measures => measures[i]), staves, now);
        if (version === 'simple') simplify(bar);
        return bar;
    });
    const { fifths } = bars[0];
    const mode = findMode(parts, bars.findLast(b => b.upper || b.lower)!);
    if (strummed) {
        for (const bar of bars) {
            keepMelody(bar);
            bar.lower = null;
        }
    }
    const notes = bars.map(readNotes);

    const keys: Key[] = (strummed ? keysToStrum(strummed, instrument, strumming ? semitones : null) : keysToPick(notes, fifths, mode, target)).map(semitones => ({ semitones, name: keyName(moveKey(fifths, semitones), mode) }));
    const chosenKey = keys.find(k => semitones !== null && (k.semitones - semitones) % 12 === 0) ?? keys.at(-1)!;

    const pitches = strummed ? moveAll(notes, chosenKey.semitones) : choose(notes, chosenKey.semitones, target).pitches;
    const part = score.parts[used[0]];
    for (const [i, bar] of bars.entries()) {
        const measure = parts[0][i];
        // Before the notes change, because this reads the same elements.
        const extras = dropDoubleSigns(signsFromOthers(readBar(measure).extras, score.bars.filter(b => b !== parts[0]).map(b => b[i])));
        const voices = voicesOf(bar);
        for (const [v, voice] of voices.entries()) {
            let hasGaps = false;
            for (const event of voice.events) hasGaps = keepNotes(event, pitches, bar.fifths, chosenKey.semitones) || hasGaps;
            voice.events = voice.events.filter(e => e.notes.length || !e.isGrace);
            if (hasGaps) {
                for (const note of voice.events.flatMap(e => e.notes)) removeNotation(note, 'slur');
                beamAgain(voice, bar.beamBeat);
            }
            for (const note of voice.events.flatMap(e => e.notes)) put(note, 'voice', String(v + 1));
        }
        const shown = voices.filter(v => v.events.some(e => sounding(e).length));
        if (shown.length) hideRests(shown, bar.length, measure);
        else shown.push(readBar(measure).voices.find(v => v.events.every(e => e.notes.every(isRest))) ?? { name: '1', events: silence(0, bar.length, measure) });
        for (const note of shown.flatMap(v => v.events).flatMap(e => e.notes)) remove(note, 'staff');
        writeBar(measure, { voices: shown, extras });
        cleanSigns(measure, bar.fifths, chosenKey.semitones);
        // The names of the chords go to the strummed part.
        if (strummed) remove(measure, 'harmony');
    }
    writeSign(parts[0][0], clefFor(part, strummed ? { hasLowClef: false } : target), null);
    if (mark) parts[0][0].prepend(wordsFor(part, mark));
    for (const other of score.parts) if (other !== part) other.remove();
    part.replaceChildren(...parts[0]);
    describePart(score.doc, part, target);
    if (strummed) addStrumming(score.doc, instrument, { ...strummed, chords: strummed.chords.map(p => ({ ...p, chord: moveChord(p.chord, chosenKey.semitones) })) });
    return { xml: writeScore(score.doc), keys, semitones: chosenKey.semitones, tempo, ...(strumming && strummed && { strumming }) };
}

/** In the space of one staff, most rests would get in the way of other voices. */
function hideRests(voices: Voice[], length: number, measure: Element) {
    const [first, ...others] = voices;
    const isSilent = (e: Event) => !sounding(e).length;
    for (const event of others.flatMap(v => v.events)) if (isSilent(event)) event.notes = [];
    const isCovered = (from: number, to: number) => others.some(v => v.events.some(e => !isSilent(e) && e.start <= from && e.start + e.length >= to));
    for (const event of first.events) if (isSilent(event) && isCovered(event.start, event.start + event.length)) event.notes = [];
    // The bar must stay as long as it was, also if the voice that filled it is gone.
    const end = barLength({ voices: [first], extras: [] });
    if (!isCovered(end, length)) first.events.push(...silence(end, length, measure));
}

function wordsFor(parent: Element, mark: string): Element {
    const direction = make(parent, 'direction');
    direction.setAttribute('placement', 'above');
    const type = make(direction, 'direction-type');
    type.append(make(type, 'words', mark));
    direction.append(type);
    return direction;
}

/** Writes the notes of a clarinet, for example, as they sound. */
function soundAsWritten(measures: Element[]) {
    let shift = 0;
    /** As written. */
    let fifths = 0;
    for (const el of measures.flatMap(m => [...m.getElementsByTagName('*')])) {
        if (el.tagName === 'attributes') {
            // The standard puts the key first, which already needs this.
            const [transposed] = children(el, 'transpose');
            if (transposed) shift = semitonesIn(transposed);
        } else if (el.tagName === 'fifths') {
            fifths = Number(el.textContent) || 0;
            el.textContent = String(moveKey(fifths, shift));
        } else if (el.tagName === 'note' && shift && !isRest(el)) {
            const { line, alter } = transpose(lineOf(el)!, alterOf(el), fifths, shift);
            setPitch(el, line, alter);
        } else if (el.tagName === 'harmony' && shift) moveChordName(el, fifths, shift);
    }
}
