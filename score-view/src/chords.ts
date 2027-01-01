/** Works out which chords go with a piece, from the names printed in it or from its notes. */
import { barLength, type Event, isRest, midiOf, midiOfLine, put, QUARTER, readBar, silence, staffOf, steps, writeBar } from './bar';
import type { Chord, Kind, Placed } from './messages';
import { isName, nameText, readName, timeOfName, toneText, usualText } from './names';
import { isStrummed, mayBeShort, tracksOf } from './score';
import { barLengthIn, fifthsIn, readTime, stateAtStart, statesIn } from './signs';
import { child, children, make, textOf } from './xml';

/** The sign is what musicians write after the root. "notes" counts semitones from the root. */
export const kinds: Record<Kind, { sign: string; notes: number[] }> = {
    major: { sign: '', notes: [0, 4, 7] },
    minor: { sign: 'm', notes: [0, 3, 7] },
    dominant: { sign: '7', notes: [0, 4, 7, 10] },
    'minor-seventh': { sign: 'm7', notes: [0, 3, 7, 10] },
    'major-seventh': { sign: 'maj7', notes: [0, 4, 7, 11] },
    'suspended-fourth': { sign: 'sus4', notes: [0, 5, 7] },
    diminished: { sign: 'dim', notes: [0, 3, 6] }
};

const isSame = (a: Chord | null, b: Chord | null) => a?.root === b?.root && a?.kind === b?.kind;
export const notesOf = ({ root, kind }: Chord) => kinds[kind].notes.map(n => (root + n) % 12);
export const inOctave = (n: number) => ((n % 12) + 12) % 12;
export const moveChord = (chord: Chord | null, semitones: number): Chord | null => chord && { ...chord, root: inOctave(chord.root + semitones) };

/** The seven notes of a key are seven fifths in a row, from the one below its first step. */
export const isInKey = (note: number, fifths: number) => inOctave(note * 7 - fifths + 1) < 7;

/** The name of a note, counted from C, that fits the key best. */
export function spell(pitch: number, fifths: number): { step: number; alter: number } {
    // In fifths from C. The notes of a key lie around the second one after its first step.
    const above = inOctave(pitch * 7);
    const fifth = above - (fifths + 2) >= 6 ? above - 12 : above - (fifths + 2) < -6 ? above + 12 : above;
    return { step: (((fifth * 4) % 7) + 7) % 7, alter: Math.floor((fifth + 1) / 7) };
}

export function chordName({ root, kind }: Chord, fifths: number): string {
    const { step, alter } = spell(root, fifths);
    return `${steps[step]}${(alter < 0 ? 'b' : '#').repeat(Math.abs(alter))}${kinds[kind].sign}`;
}

/** Puts chords in order and leaves only real changes. */
export function tidy(placed: Placed[]): Placed[] {
    const sorted = [...placed].sort((a, b) => a.bar - b.bar || a.at - b.at);
    return sorted.filter(({ chord }, i) => !isSame(chord, sorted[i - 1]?.chord ?? null));
}

/** What is in force at some place. */
export const chordAt = (placed: Placed[], bar: number, at: number): Chord | null => placed.findLast(p => p.bar < bar || (p.bar === bar && p.at <= at))?.chord ?? null;

/** Printed names seldom count for more bars than this. */
const LONG = 4;

/** Some pieces have only a few names, such as those that the user added. Far from them, the notes decide. */
function fillGaps(printed: Placed[], parts: Element[][]): Placed[] {
    const bars = [...new Set(printed.map(p => p.bar))];
    const gaps = [-1, ...bars].flatMap((bar, i) => {
        const next = bars[i] ?? parts[0].length;
        const isSilent = bar >= 0 && !printed.findLast(p => p.bar === bar)!.chord;
        return next - Math.max(0, bar) > LONG && !isSilent ? [{ from: bar + 1, to: next }] : [];
    });
    if (!gaps.length) return printed;
    return [...printed, ...findChords(parts).filter(p => gaps.some(g => p.bar >= g.from && p.bar < g.to))];
}

/** "parts" has the bars of each part. */
export function chordsOf(parts: Element[][]): Placed[] {
    const printed = printedChords(parts);
    const chords = printed.length ? fillGaps(printed, parts) : findChords(parts);
    // An upbeat is for the melody alone.
    const expected = barLengthIn(stateAtStart(parts[0][0]));
    const isUpbeat = parts[0].length > 1 && mayBeShort(parts, 0) && !!expected && Math.max(...parts.map(p => barLength(readBar(p[0])))) < expected;
    if (!isUpbeat || printed.some(p => p.bar === 0)) return tidy(chords);
    const first = chordAt(chords, 1, 0);
    return tidy([...chords.filter(p => p.bar > 0), ...(first ? [{ bar: 1, at: 0, chord: first }] : [])]);
}

/** How many sharps the key has that fits some chords best. Below 0, how many flats. */
export function keyOfChords(placed: Placed[]): number {
    const notes = placed.flatMap(p => (p.chord ? notesOf(p.chord) : []));
    const fit = (fifths: number) => notes.filter(n => isInKey(n, fifths)).length;
    // With few sharps and flats first, because those keys are more common.
    return [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6].reduce((best, fifths) => (fit(fifths) > fit(best) ? fifths : best));
}

// --------------------------------------------------------- Printed names

/** Files know many more kinds. These come closest. */
function closestKind(name: string): Kind | null {
    if (name === 'none') return null;
    if (name in kinds) return name as Kind;
    if (/dimin/.test(name)) return 'diminished';
    if (/^minor-(9|11|13|ninth)/.test(name)) return 'minor-seventh';
    if (/^minor|^major-minor/.test(name)) return 'minor';
    if (/^major-(9|11|13|ninth)/.test(name)) return 'major-seventh';
    if (/^dominant/.test(name)) return 'dominant';
    return 'major';
}

export function printedChords(parts: Element[][]): Placed[] {
    const found: Placed[] = [];
    for (const measures of parts) {
        // Another part often has the same names again. But a scan has them in the top part of each line, which may change.
        const known = new Set(found.map(p => p.bar));
        for (const [bar, measure] of measures.entries()) {
            if (known.has(bar)) continue;
            for (const extra of readBar(measure).extras.filter(isName)) {
                const harmony = extra.node as Element;
                const root = child(harmony, 'root');
                const kind = closestKind(textOf(harmony, 'kind'));
                const step = root ? steps.indexOf(textOf(root, 'root-step')) : -1;
                if (kind && step < 0) continue;
                const pitch = midiOfLine(step) + (Number(root && textOf(root, 'root-alter')) || 0);
                found.push({ bar, at: timeOfName(extra), chord: kind && { root: inOctave(pitch), kind } });
            }
        }
    }
    return found.some(p => p.chord) ? found.sort((a, b) => a.bar - b.bar || a.at - b.at) : [];
}

/** alphaTab leaves out the bass, and would show the note C with "N.C.", for no chord. */
function completeName(harmony: Element) {
    const kind = child(harmony, 'kind');
    const name = readName(harmony);
    if (!kind || !name) return;
    const { root, bass } = name;
    // Without a sign that we know, alphaTab may know one.
    if (!kind.hasAttribute('text') && usualText(name.kind) === null && !bass && name.kind !== 'none') return;
    // They are in the text now.
    for (const degree of children(harmony, 'degree')) degree.remove();
    if (name.kind === 'none') child(harmony, 'root')?.remove();
    kind.setAttribute('text', name.kind === 'none' ? nameText(name) : nameText(name).slice(toneText(root).length));
}

/**
 * Only for showing a bar. alphaTab puts a name above the next note, which is
 * wrong if it stands over a long note that goes on. Such names get a voice of
 * their own with rests, and the answer is true. The rests have to be hidden.
 */
export function placeNames(measure: Element): boolean {
    const bar = readBar(measure);
    const end = barLength(bar);
    // alphaTab does not know that a name can come later than it stands in the file.
    const names = bar.extras.filter(isName).map(e => ({ at: Math.min(timeOfName(e), end), isLater: timeOfName(e) !== e.at, node: e.node })).sort((a, b) => a.at - b.at);
    for (const { node } of names) completeName(node as Element);
    const [upper] = bar.voices;
    const begins = (at: number) => upper?.events.some(e => e.start === at && !e.isGrace && e.notes.length && staffOf(e.notes[0]) === 1);
    if (names.every(({ at, isLater }) => begins(at) && !isLater)) return false;
    writeBar(measure, { ...bar, extras: bar.extras.filter(e => !isName(e)) });
    const move = (name: 'backup' | 'forward', length: number) => {
        const el = make(measure, name);
        el.append(make(measure, 'duration', String(length)));
        if (length) measure.append(el);
    };
    move('backup', end);
    move('forward', names[0].at);
    for (const [i, { at, node }] of names.entries()) {
        measure.append(node);
        // A high number, because alphaTab draws the stems of the first voice as if it were alone.
        for (const { notes } of silence(at, Math.max(at, names[i + 1]?.at ?? end), measure)) {
            for (const note of notes) {
                put(note, 'voice', '99');
                put(note, 'staff', '1');
            }
            measure.append(...notes);
        }
    }
    return true;
}

/** The same for a whole piece, as the last step before it is shown. "named" tells which bars got such rests. Parts are counted as in the list at the start of the file. */
export function placeAllNames(xml: string): { xml: string; named: { part: number; bar: number }[] } {
    const unchanged = { xml, named: [] };
    if (!xml.includes('<harmony')) return unchanged;
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    // There, every name stands on a stroke.
    if (isStrummed(doc.documentElement)) return unchanged;
    const named = tracksOf(doc.documentElement).flatMap(({ track, part }) => children(part, 'measure').flatMap((measure, bar) => (placeNames(measure) ? [{ part: track, bar }] : [])));
    return { xml: new XMLSerializer().serializeToString(doc), named };
}

// -------------------------------------------------------------- From the notes

/** How surprising each kind is, compared with a plain major or minor chord. */
const RARE: Record<Kind, number> = { major: 0, minor: 0, dominant: 0.12, 'minor-seventh': 0.22, 'major-seventh': 0.3, 'suspended-fourth': 0.3, diminished: 0.3 };
const chords: Chord[] = (Object.keys(kinds) as Kind[]).flatMap(kind => Array.from({ length: 12 }, (_, root) => ({ root, kind })));

interface Beat {
    bar: number;
    at: number;
    /** How much of each of the twelve notes is heard. */
    weights: number[];
    /** The lowest note that begins here, or goes on. */
    bass: number | null;
    /** What a change of the chord costs here. */
    change: number;
    fifths: number;
}

/** What the notes of one beat say for or against a chord, from about -1 to 1.5. */
function fit({ weights, bass, fifths }: Beat, chord: Chord): number {
    const sum = weights.reduce((a, b) => a + b, 0);
    if (!sum) return 0;
    const notes = notesOf(chord);
    const inside = notes.reduce((a, n) => a + weights[n], 0) / sum;
    const heard = notes.filter(n => weights[n] > 0.1 * sum).length / notes.length;
    const lowest = bass === chord.root ? 0.35 : bass !== null && notes.includes(bass) ? 0.05 : -0.2;
    // A single short note says little.
    const certainty = sum / (sum + 0.6);
    return certainty * (2 * inside - 1 + 0.4 * heard + lowest + (notes.every(n => isInKey(n, fifths)) ? 0.15 : 0) - RARE[chord.kind]);
}

/** Two beats in 6/8, four in 4/4 and in 2/2. */
export const beatOf = ({ beats, beatType }: { beats: number; beatType: number }): number =>
    beatType >= 8 && beats % 3 === 0 ? (QUARTER * 12) / beatType : Math.min(QUARTER, (QUARTER * 4) / beatType);

function findChords(parts: Element[][]): Placed[] {
    const beats: Beat[] = [];
    for (const [bar, now] of statesIn(parts[0]).entries()) {
        const time = readTime(now);
        const size = beatOf(time);
        const full = (time.beats * QUARTER * 4) / time.beatType;
        const read = parts.map(measures => readBar(measures[bar]));
        const events = read.flatMap(b => b.voices.flatMap(v => v.events)).filter(e => !e.isGrace);
        for (let at = 0; at < Math.max(...read.map(barLength)); at += size) {
            const isMiddle = at === full / 2;
            beats.push({ bar, at, ...hear(events, at, at + size), change: at === 0 ? CHANGE[0] : isMiddle ? CHANGE[1] : CHANGE[2], fifths: fifthsIn(now) });
        }
    }
    const path = best(beats);
    // Where the music is silent, so is the accompaniment.
    const silent = new Set(parts[0].flatMap((_, bar) => (beats.some(b => b.bar === bar && b.bass !== null) ? [] : [bar])));
    return beats.map(({ bar, at }, i) => ({ bar, at, chord: silent.has(bar) ? null : chords[path[i]] }));
}

/** In the order: at the start of a bar, in its middle, elsewhere. */
const CHANGE = [0.25, 0.6, 1.1];

function hear(events: Event[], from: number, to: number): Pick<Beat, 'weights' | 'bass'> {
    const weights = Array<number>(12).fill(0);
    let bass: number | null = null;
    const sounding = events.flatMap(e => {
        const length = Math.min(e.start + e.length, to) - Math.max(e.start, from);
        return length > 0 ? e.notes.filter(n => !isRest(n)).map(n => ({ pitch: Math.round(midiOf(n)!), length })) : [];
    });
    const top = Math.max(...sounding.map(n => n.pitch));
    for (const { pitch, length } of sounding) {
        // The melody often passes through notes that are not in the chord.
        const isMelody = pitch === top && sounding.length > 1;
        weights[inOctave(pitch)] += (length / QUARTER) * (isMelody ? 0.5 : 1);
        if (bass === null || pitch < bass) bass = pitch;
    }
    return { weights, bass: bass === null ? null : inOctave(bass) };
}

/** The most likely chord for each beat, so that they don't change too often. */
function best(beats: Beat[]): number[] {
    let scores = chords.map(() => 0);
    const from: number[][] = [];
    for (const [i, beat] of beats.entries()) {
        const top = scores.indexOf(Math.max(...scores));
        const changed = scores[top] - (i ? beat.change : 0);
        const before = scores.map((score, c) => (score >= changed ? c : top));
        from.push(before);
        scores = chords.map((chord, c) => Math.max(scores[c], changed) + fit(beat, chord));
    }
    const path: number[] = [];
    let at = scores.indexOf(Math.max(...scores));
    for (let i = beats.length - 1; i >= 0; i--) {
        path.unshift(at);
        at = from[i][at];
    }
    return path;
}
