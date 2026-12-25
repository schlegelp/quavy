/**
 * Arranges music for piano, or for several instruments, for one guitar. The
 * melody and the bass come first. Whatever else fits under one hand fills the
 * space between them.
 */
import { alterOf, barLength, beamAgain, closestLength, type Event, firstStaff, hasTie, insert, isRest, lineOf, midiOf, put, QUARTER, readBar, remove, removeNotation, setLength, setPitch, type Voice, writeBar } from './bar';
import { findPositions, handFor, LAST_FRET } from './fingering';
import type { Arrangement, Key, Version } from './messages';
import { parseScore } from './score';
import { fifthsIn, readTime, type State, stateAfter, stateAtStart, writeSign } from './signs';
import { instruments } from './strings';
import { all, child, children, make, textOf } from './xml';

const { tuning, program } = instruments.guitar;
const LOWEST = Math.min(...tuning);
const HIGHEST = Math.max(...tuning) + LAST_FRET;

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
    length: number;
}

const sounding = (event: Event) => event.notes.filter(n => !isRest(n));
const byPitch = (a: Element, b: Element) => midiOf(a)! - midiOf(b)!;

function meanPitch(voice: Voice): number {
    const notes = voice.events.flatMap(sounding).map(n => midiOf(n)!);
    return notes.reduce((sum, n) => sum + n, 0) / notes.length;
}

/** Moves notes into an event with the same start. What is left stays behind. */
function mergeInto(target: Voice, from: Voice, sameLength: boolean) {
    for (const event of from.events) {
        const notes = sounding(event);
        if (!notes.length || event.isGrace) continue;
        const twin = target.events.find(e => !e.isGrace && e.start === event.start && e.notes.length && (!sameLength || e.length === event.length));
        if (!twin) continue;
        const known = sounding(twin).map(midiOf);
        // Only the rhythm of the event counts now.
        for (const note of notes) copyLength(twin.notes[0], note);
        twin.notes = [...sounding(twin), ...notes.filter(n => !known.includes(midiOf(n)))];
        event.notes = [];
    }
}

function copyLength(from: Element, to: Element) {
    remove(to, 'duration', 'type', 'dot', 'time-modification');
    for (const name of ['duration', 'type', 'dot', 'time-modification']) for (const el of children(from, name)) insert(to, el.cloneNode(true) as Element);
}

/** "staves" has the number of staves in each part. */
function takeApart(measures: Element[], staves: number[], fifths: number): Bar {
    const count = staves.reduce((sum, n) => sum + n, 0);
    const voices = measures.flatMap((measure, p) => {
        const before = staves.slice(0, p).reduce((sum, n) => sum + n, 0);
        return readBar(measure).voices.map(voice => ({ voice, staff: before + Math.min(staves[p], firstStaff(voice)) }));
    });
    const length = Math.max(0, ...voices.map(({ voice }) => barLength({ voices: [voice], extras: [] })));
    const playing = voices.filter(({ voice }) => voice.events.some(e => sounding(e).length));
    const on = (staff: number) => playing.filter(v => v.staff === staff).map(v => v.voice);
    const upper = on(1).sort((a, b) => meanPitch(b) - meanPitch(a))[0] ?? null;
    const lower = on(count).filter(v => v !== upper).sort((a, b) => meanPitch(a) - meanPitch(b))[0] ?? null;
    const others = playing.map(v => v.voice).filter(v => v !== upper && v !== lower);
    for (const voice of others) {
        if (upper) mergeInto(upper, voice, true);
        if (lower) mergeInto(lower, voice, false);
        // It has a place of its own only for notes. Rests would just fill the page.
        for (const event of voice.events) if (!sounding(event).length || event.isGrace) event.notes = [];
    }
    return { upper, lower, others: others.filter(v => v.events.some(e => e.notes.length)), fifths, length };
}

/** Rests from one time to another. */
function silence(from: number, to: number, parent: Element): Event[] {
    const events: Event[] = [];
    while (to - from >= QUARTER / 16) {
        const rest = make(parent, 'note');
        rest.append(make(rest, 'rest'));
        const event: Event = { start: from, length: 0, notes: [rest], isGrace: false };
        setLength(event, closestLength(to - from));
        events.push(event);
        from += event.length;
    }
    if (from < to) events.push({ start: from, length: to - from, notes: [], isGrace: false });
    return events;
}

// ------------------------------------------------------------ Simple version

/** Keeps the melody, and turns broken chords and chords into single bass notes. */
function simplify(bar: Bar, state: State) {
    bar.others = [];
    for (const event of bar.upper?.events ?? []) {
        const top = sounding(event).sort(byPitch).at(-1);
        if (!top) continue;
        if (top !== event.notes[0]) handOver(event.notes[0], top);
        event.notes = [top];
    }
    if (!bar.lower) return;
    const { beats, beatType } = readTime(state);
    const isInThrees = beatType >= 8 && beats % 3 === 0;
    const beat = ((QUARTER * 4) / beatType) * (isInThrees ? 3 : 1);
    const count = beats / (isInThrees ? 3 : 1);
    const played = bar.lower.events.filter(e => !e.isGrace && sounding(e).length);
    const melody = bar.upper?.events.filter(e => sounding(e).length) ?? [];

    const kept: { start: number; note: Element }[] = [];
    for (let start = 0; start < bar.length; start += beat) {
        const within = played.filter(e => e.start >= start && e.start < start + beat);
        const lowest = within.map(e => ({ start: e.start, note: sounding(e).sort(byPitch)[0] })).filter(({ start, note }) => !start || !hasTie(note, 'stop'));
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
    for (const [i, { start, note }] of kept.entries()) {
        const next = kept[i + 1]?.start ?? bar.length;
        const end = Math.max(...played.filter(e => e.start < next).map(e => e.start + e.length));
        events.push(...silence(now, start, model));
        const copy = make(model, 'note');
        setPitch(copy, lineOf(note)!, alterOf(note));
        const event: Event = { start, length: 0, notes: [copy], isGrace: false };
        // The rest of a length that cannot be written as one note is silent.
        setLength(event, closestLength(Math.min(next, end) - start));
        events.push(event);
        now = start + event.length;
    }
    events.push(...silence(now, bar.length, model));
    bar.lower = { name: bar.lower.name, events };
}

// ------------------------------------------------------- Choosing the notes

const known = new Map<string, number | null>();
/** As handFor(), whatever the order of the notes. */
function hand(notes: number[]): number | null {
    const sorted = [...new Set(notes)].sort((a, b) => a - b);
    const name = sorted.join();
    let result = known.get(name);
    if (result === undefined) known.set(name, (result = handFor(sorted, tuning)));
    return result;
}
/** Up to this fret, chords are comfortable. */
const COMFORTABLE = 7;

interface Sounding {
    pitch: number;
    end: number;
    isMelody: boolean;
}

interface Result {
    /** Shares from 0 to 1. */
    melody: number;
    bass: number;
    all: number;
    /** The notes that begin together, as the guitar plays them. */
    groups: number[][];
}

/** Finds a pitch for every note, moved by some semitones, or null if it is left out. */
function choose(bars: Bar[], semitones: number, use: (note: Element, pitch: number | null) => void = () => {}): Result {
    const count = { melody: 0, bass: 0, all: 0, melodyKept: 0, bassKept: 0, allKept: 0 };
    const groups: number[][] = [];
    /** By the pitch in the original: what became of notes that go on. */
    let tied = new Map<number, number | null>();
    for (const bar of bars) {
        let held: Sounding[] = [];
        const events = [bar.upper, bar.lower, ...bar.others].flatMap(voice => voice?.events.map(event => ({ event, voice })) ?? []).filter(({ event }) => sounding(event).length);
        for (const { event, voice } of events) {
            if (!event.isGrace) continue;
            const [top, ...rest] = sounding(event).sort((a, b) => byPitch(b, a));
            const pitch = midiOf(top)! + semitones;
            use(top, voice === bar.upper && pitch >= LOWEST && pitch <= HIGHEST ? pitch : null);
            for (const note of rest) use(note, null);
        }
        // Notes that are too low move up together with the rest of the left hand, so that broken chords keep their shape.
        const lowest = Math.min(...(bar.lower?.events.flatMap(sounding).map(n => midiOf(n)!) ?? []), Infinity) + semitones;
        const up = lowest < LOWEST ? Math.ceil((LOWEST - lowest) / 12) * 12 : 0;
        const goesOn = new Map<number, number | null>();
        for (const start of [...new Set(events.map(e => e.event.start))].sort((a, b) => a - b)) {
            held = held.filter(h => h.end > start);
            const now = events.filter(({ event }) => event.start === start && !event.isGrace);
            const chosen: number[] = [];
            const finish = (note: Element, event: Event, pitch: number | null, isMelody: boolean, isOuter: boolean) => {
                const original = midiOf(note)!;
                if (hasTie(note, 'start')) goesOn.set(original, pitch);
                use(note, pitch);
                if (pitch === null) return;
                chosen.push(pitch);
                count.allKept++;
                if (isOuter) held.push({ pitch, end: start + event.length, isMelody });
            };
            const waiting: { note: Element; event: Event; role: 'melody' | 'bass' | 'inner'; up: number }[] = [];
            for (const { event, voice } of now) {
                const notes = sounding(event).sort(byPitch);
                for (const note of notes) {
                    const role = voice === bar.upper && note === notes.at(-1) ? 'melody' : voice === bar.lower && note === notes[0] ? 'bass' : 'inner';
                    count.all++;
                    const from = hasTie(note, 'stop') ? (goesOn.get(midiOf(note)!) ?? (start === 0 ? tied.get(midiOf(note)!) : undefined)) : undefined;
                    if (from === undefined) waiting.push({ note, event, role, up: voice === bar.lower ? up : 0 });
                    else finish(note, event, from, role === 'melody', role !== 'inner');
                }
            }
            const top = () => Math.max(...held.filter(h => h.isMelody).map(h => h.pitch), LOWEST - 1);
            for (const { note, event } of waiting.filter(w => w.role === 'melody')) {
                let pitch = midiOf(note)! + semitones;
                while (pitch > HIGHEST) pitch -= 12;
                while (pitch < LOWEST) pitch += 12;
                count.melody++;
                count.melodyKept += pitch === midiOf(note)! + semitones ? 1 : 0;
                finish(note, event, pitch, true, true);
            }
            const melody = top() >= LOWEST ? top() : HIGHEST + 1;
            /** Tries other octaves too. Without "isNeeded", it must not get in the way of long notes, or move the hand far up. */
            const place = (note: Element, up: number, isNeeded: boolean, above = LOWEST - 1) => {
                const pitches = [0, 12, -12, 24].map(o => midiOf(note)! + semitones + up + o).filter(p => p >= LOWEST && p > above && p < melody && !chosen.includes(p));
                const long = held.map(h => h.pitch);
                const limit = isNeeded ? LAST_FRET : Math.max(COMFORTABLE, hand([...chosen, ...long]) ?? 0);
                return pitches.find(p => (hand([...chosen, ...long, p]) ?? Infinity) <= limit) ?? (isNeeded ? pitches.find(p => hand([...chosen, p]) !== null) : undefined) ?? null;
            };
            for (const { note, event, up } of waiting.filter(w => w.role === 'bass')) {
                held = held.filter(h => h.isMelody || chosen.includes(h.pitch));
                const pitch = place(note, up, true);
                count.bass++;
                count.bassKept += pitch === null ? 0 : 1;
                finish(note, event, pitch, false, true);
            }
            const bass = Math.min(...held.filter(h => !h.isMelody).map(h => h.pitch), HIGHEST);
            const inner = waiting.filter(w => w.role === 'inner').sort((a, b) => byPitch(b.note, a.note));
            for (const { note, event, up } of inner) finish(note, event, place(note, up, false, bass < HIGHEST ? bass : undefined), false, false);
            if (chosen.length) groups.push(chosen);
        }
        tied = goesOn;
    }
    const share = (part: number, whole: number) => (whole ? part / whole : 1);
    return { melody: share(count.melodyKept, count.melody), bass: share(count.bassKept, count.bass), all: share(count.allKept, count.all), groups };
}

// ---------------------------------------------------------------------- Keys

/** With as few sharps or flats as possible. */
const moveKey = (fifths: number, semitones: number) => (semitones % 12 ? ((((fifths + 7 * semitones + 5) % 12) + 12) % 12) - 5 : fifths);

/** How well the piece lies on the guitar in a key. The numbers are percentages, weighed by how much they matter. */
function ease(bars: Bar[], semitones: number): number {
    const { melody, bass, all, groups } = choose(bars, semitones);
    const frets = findPositions(groups, tuning).map(positions => positions.flatMap(p => (p ? [p.fret] : [])));
    const hands = frets.map(f => f.filter(Boolean)).flatMap(pressed => (pressed.length ? [Math.min(...pressed)] : []));
    const percent = (part: number, whole: number) => (100 * part) / Math.max(1, whole);
    const jumps = percent(hands.filter((h, i) => i > 0 && Math.abs(h - hands[i - 1]) > 5).length, hands.length);
    const high = percent(hands.filter(h => h > 7).length, hands.length);
    const notes = frets.flat();
    const open = percent(notes.filter(f => f === 0).length, notes.length);
    return 300 * melody + 200 * bass + 100 * all - jumps - 2 * high + open / 2;
}

/** These use many open strings: C, G, D, A and E major, and D, A and E minor. Without knowing the mode, both should be fine. */
const isEasyKey = (fifths: number, isMinor: boolean | null) => fifths >= (isMinor ? -1 : 0) && fifths <= (isMinor === false ? 4 : 1);
/** Another key has to be this much easier to be worth it. */
const WORTH_IT = 6;

const best = (bars: Bar[], choices: number[]) => choices.map(semitones => ({ semitones, ease: ease(bars, semitones) })).reduce((a, b) => (b.ease > a.ease ? b : a));

function keyName(fifths: number, isMinor: boolean | null): string {
    const tonic = (f: number) => `${'FCGDAEB'[(f + 1 + 14) % 7]}${f > 5 ? '♯' : f < -1 ? '♭' : ''}`;
    const major = `${tonic(fifths)} major`;
    const minor = `${tonic(fifths + 3)} minor`;
    return isMinor === null ? `${major} / ${minor}` : isMinor ? minor : major;
}

/** Null if there is no telling. */
function findMode(bars: Element[][], last: Bar): boolean | null {
    const mode = all(bars[0][0], 'mode')[0]?.textContent?.trim();
    if (mode === 'minor' || mode === 'major') return mode === 'minor';
    const notes = [last.upper, last.lower, ...last.others].flatMap(v => v?.events.flatMap(sounding) ?? []);
    if (!notes.length) return null;
    // Most pieces end on their first step.
    const ending = Math.min(...notes.map(n => midiOf(n)!)) % 12;
    const major = (((last.fifths * 7) % 12) + 12) % 12;
    return ending === major ? false : ending === (major + 9) % 12 ? true : null;
}

// ------------------------------------------------------- Putting together

/** Moves a pitch by an interval, so that the notes keep their names in the new key. */
function transpose(line: number, alter: number, fifths: number, semitones: number): { line: number; alter: number } {
    const change = moveKey(fifths, semitones) - fifths;
    const steps = Math.round((semitones * 7) / 12);
    // One fifth is four steps up. Of all lines with that name, take the nearest.
    const lines = steps + ((((4 * change - steps + 3) % 7) + 7) % 7) - 3;
    const semitonesOf = (l: number) => Math.floor(l / 7) * 12 + [0, 2, 4, 5, 7, 9, 11][l % 7];
    return { line: line + lines, alter: semitonesOf(line) + alter + semitones - semitonesOf(line + lines) };
}

function setRest(note: Element) {
    for (const name of ['tied', 'slur', 'technical', 'articulations', 'ornaments', 'arpeggiate', 'fermata', 'dynamics']) removeNotation(note, name);
    remove(note, 'chord', 'pitch', 'tie', 'accidental', 'stem', 'notehead', 'beam', 'lyric');
    insert(note, make(note, 'rest'));
}

/** Beams and signs belong to the first note of a chord. */
function handOver(from: Element, to: Element) {
    for (const beam of children(from, 'beam')) insert(to, beam);
    for (const el of children(from, 'notations').flatMap(n => [...n.children])) {
        if (el.tagName === 'tied' || el.tagName === 'technical') continue;
        let notations = child(to, 'notations');
        if (!notations) insert(to, (notations = make(to, 'notations')));
        notations.append(el);
    }
}

/** Leaves the chosen notes of an event. */
function keepNotes(event: Event, chosen: Map<Element, number | null>, fifths: number, semitones: number): boolean {
    if (!sounding(event).length) return false;
    const [first] = event.notes;
    const kept = event.notes.filter(n => typeof chosen.get(n) === 'number').sort((a, b) => chosen.get(b)! - chosen.get(a)!);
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
        const octaves = Math.round((chosen.get(note)! - midiOf(note)! - semitones) / 12);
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
        const step = el && 'CDEFGAB'.indexOf(textOf(el, `${name}-step`));
        if (!el || step === null || step < 0) continue;
        const moved = transpose(28 + step, Number(textOf(el, `${name}-alter`)) || 0, fifths, semitones);
        el.replaceChildren(make(el, `${name}-step`, 'CDEFGAB'[moved.line % 7]));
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
    const seen = new Set<string>();
    for (const direction of children(measure, 'direction')) {
        remove(direction, 'staff', 'voice');
        const text = new XMLSerializer().serializeToString(direction);
        // Both hands often have the same sign.
        const isAgain = seen.has(text);
        seen.add(text);
        if (isAgain || (!child(direction, 'direction-type') && !child(direction, 'sound'))) direction.remove();
        // The standard asks for at least one.
        else if (!child(direction, 'direction-type')) direction.prepend(make(direction, 'direction-type', ''));
    }
    for (const harmony of children(measure, 'harmony')) moveChordName(harmony, fifths, semitones);
}

function describePart(doc: Document, part: Element) {
    const [list] = all(doc.documentElement, 'part-list');
    const id = part.getAttribute('id') ?? 'P1';
    const entry = make(list ?? doc.documentElement, 'score-part');
    entry.setAttribute('id', id);
    const instrument = make(entry, 'score-instrument');
    instrument.append(make(instrument, 'instrument-name', 'Guitar'));
    const midi = make(entry, 'midi-instrument');
    midi.append(make(midi, 'midi-channel', '1'), make(midi, 'midi-program', String(program + 1)));
    for (const el of [instrument, midi]) el.setAttribute('id', `${id}-I1`);
    entry.append(make(entry, 'part-name', 'Guitar'), instrument, midi);
    list?.replaceChildren(entry);
}

/** Sound and file have the same pitch, and the small 8 below the clef tells that they are written an octave higher. */
function guitarClef(parent: Element): Element {
    const clef = make(parent, 'clef');
    clef.append(make(clef, 'sign', 'G'), make(clef, 'line', '2'), make(clef, 'clef-octave-change', '-1'));
    return clef;
}

/** "semitones" is null for the key that suits the guitar best. The two versions can lie in different octaves. "mark" is the speed mark printed on the page, for scans. */
export function arrange(source: string, version: Version, semitones: number | null, mark = ''): Arrangement {
    const score = parseScore(source);
    const isPlayed = (part: Element) => all(part, 'pitch').length > 0;
    const used = score.parts.flatMap((part, p) => (isPlayed(part) ? [p] : []));
    if (!used.length) throw new Error('There are no notes to arrange.');
    const parts = used.map(p => score.bars[p]);
    const staves = parts.map(measures => Math.max(1, ...measures.flatMap(m => all(m, 'staff')).map(s => Number(s.textContent) || 1)));

    // Instruments that sound higher or lower than written.
    for (const measures of parts) soundAsWritten(measures);
    let state: State = new Map();
    const bars = parts[0].map((_, i) => {
        const now = new Map([...state, ...stateAtStart(parts[0][i])]);
        state = stateAfter(state, parts[0][i]);
        const bar = takeApart(parts.map(measures => measures[i]), staves, fifthsIn(now));
        if (version === 'simple') simplify(bar, now);
        return { bar, beat: (QUARTER * 4) / readTime(now).beatType };
    });
    const music = bars.map(b => b.bar);

    const { fifths } = music[0];
    const isMinor = findMode(parts, music.findLast(b => b.upper || b.lower)!);
    const original = best(music, [0, 12, -12]);
    const choices = isEasyKey(fifths, isMinor) ? [] : Array.from({ length: 23 }, (_, i) => i - 11).filter(s => s && isEasyKey(moveKey(fifths, s), isMinor));
    const keys: Key[] = [{ semitones: original.semitones, name: keyName(fifths, isMinor) }];
    const other = choices.length ? best(music, choices) : original;
    if (other.ease > original.ease + WORTH_IT) keys.push({ semitones: other.semitones, name: keyName(moveKey(fifths, other.semitones), isMinor) });
    const chosenKey = keys.find(k => semitones !== null && (k.semitones - semitones) % 12 === 0) ?? keys.at(-1)!;

    const chosen = new Map<Element, number | null>();
    choose(music, chosenKey.semitones, (note, pitch) => chosen.set(note, pitch));
    const part = score.parts[used[0]];
    for (const [i, { bar, beat }] of bars.entries()) {
        const measure = parts[0][i];
        // Before the notes change, because this reads the same elements.
        const { extras } = readBar(measure);
        const voices = [bar.upper, bar.lower, ...bar.others].flatMap(v => v ?? []);
        for (const [v, voice] of voices.entries()) {
            let hasGaps = false;
            for (const event of voice.events) hasGaps = keepNotes(event, chosen, bar.fifths, chosenKey.semitones) || hasGaps;
            voice.events = voice.events.filter(e => e.notes.length || !e.isGrace);
            if (hasGaps) {
                for (const note of voice.events.flatMap(e => e.notes)) removeNotation(note, 'slur');
                beamAgain(voice, beat);
            }
            for (const note of voice.events.flatMap(e => e.notes)) {
                remove(note, 'staff');
                put(note, 'voice', String(v + 1));
            }
        }
        const playing = voices.filter(v => v.events.some(e => sounding(e).length));
        if (playing.length) hideRests(playing, bar.length, measure);
        const whole = readBar(measure).voices.filter(v => v.events.every(e => e.notes.every(isRest)));
        const empty = whole.length ? whole.slice(0, 1) : [{ name: '1', events: silence(0, bar.length, measure) }];
        writeBar(measure, { voices: playing.length ? playing : empty, extras });
        for (const note of children(measure, 'note')) remove(note, 'staff');
        cleanSigns(measure, bar.fifths, chosenKey.semitones);
    }
    writeSign(parts[0][0], guitarClef(part), null);
    if (mark) parts[0][0].prepend(wordsFor(part, mark));
    for (const other of score.parts) if (other !== part) other.remove();
    part.replaceChildren(...parts[0]);
    describePart(score.doc, part);
    return { xml: new XMLSerializer().serializeToString(score.doc), keys, semitones: chosenKey.semitones };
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
    for (const measure of measures) {
        for (const el of [...measure.getElementsByTagName('*')]) {
            if (el.tagName === 'transpose') shift = (Number(textOf(el, 'chromatic')) || 0) + 12 * (Number(textOf(el, 'octave-change')) || 0);
            else if (el.tagName === 'fifths' && shift) el.textContent = String(moveKey(Number(el.textContent) || 0, shift));
            else if (el.tagName === 'note' && shift && !isRest(el)) {
                const pitch = midiOf(el)! + shift;
                const line = lineOf(el)! + Math.round((shift * 7) / 12);
                setPitch(el, line, 0);
                setPitch(el, line, pitch - midiOf(el)!);
            }
        }
    }
}
