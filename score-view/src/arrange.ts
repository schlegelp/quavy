/**
 * Arranges music for piano, or for several instruments, for one guitar or ukulele, and
 * guitar music for ukulele. The melody and the bass come first. Whatever else fits
 * under one hand fills the space between them.
 */
import { alterOf, barLength, beamAgain, closestLength, type Event, type Extra, firstStaff, handOver, hasTie, insert, isRest, lineOf, midiOf, midiOfLine, put, QUARTER, readBar, remove, removeNotation, setLength, setPitch, silence, staffOf, steps, unitsOf, type Voice, writeBar } from './bar';
import { chordsOf, moveChord } from './chords';
import { findPositions, handFor, LAST_FRET, type Times } from './fingering';
import { type Arrangement, hasStrings, type Instrument, type Key, type StringInstrument, type Strumming, type Version } from './messages';
import { parseScore, type Score, writeScore } from './score';
import { beamBeatIn, fifthsIn, readTime, semitonesIn, type State, statesIn, trebleClef, writeSign } from './signs';
import { isTempoMark } from './speed';
import { dropTablature, instruments, partEntry, shiftOf } from './strings';
import { addStrumming, effortOf, strummingIn } from './strum';
import { suggestTempo } from './tempo';
import { all, child, children, make, textOf } from './xml';

/** What the music is arranged for. */
interface Target {
    tuning: number[];
    lowest: number;
    highest: number;
    /** With as many open strings as possible: the numbers of flats (below zero) and sharps from which to which a key is easy. */
    easyKeys: Record<'major' | 'minor', [number, number]>;
    /** Results of handFor(), by the notes. */
    hands: Map<string, number | null>;
}

function target(instrument: StringInstrument, frets: number, easyKeys: Target['easyKeys']): Target {
    const { tuning } = instruments[instrument];
    return { easyKeys, tuning, lowest: Math.min(...tuning), highest: Math.max(...tuning) + frets, hands: new Map() };
}

const targets: Record<StringInstrument, Target> = {
    // C, G, D, A and E major; D, A and E minor.
    guitar: target('guitar', LAST_FRET, { major: [0, 4], minor: [-1, 1] }),
    // F, C, G, D and A major; G, D, A and E minor. Small ones have only 12 frets.
    ukulele: target('ukulele', 12, { major: [-1, 3], minor: [-2, 1] })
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
    /** Events of the upper voice that are not the melody, but fill the time between its notes. Null for other instruments than guitar and ukulele. */
    broken: Set<Event> | null;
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
function takeApart(measures: Element[], staves: number[], state: State, wasForStrings: boolean): Bar {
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
    // Of two guitars, each can have it.
    const highest = count === 1 ? 1 : Math.min(...staffs.filter(s => s < count || wasForStrings));
    const lowest = Math.max(...staffs.filter(s => s > highest || count === 1 || highest === Infinity), 0);
    // A melody can also begin in the left hand, above another voice.
    const isAbove = highest === Infinity && on(lowest).length > 1;
    const upper = on(isAbove ? lowest : highest).sort((a, b) => meanPitch(b) - meanPitch(a))[0] ?? null;
    const bassOn = (staff: number) => on(staff).filter(v => v !== upper).sort((a, b) => meanPitch(a) - meanPitch(b))[0] ?? null;
    // While the second guitar rests, the first one has the bass too.
    const lower = bassOn(lowest) ?? (wasForStrings ? bassOn(highest) : null);
    const others = playing.map(v => v.voice).filter(v => v !== upper && v !== lower);
    for (const voice of others) {
        if (upper && on(highest).includes(voice)) fillRests(upper, voice);
        if (upper) mergeInto(upper, voice, true);
        if (lower) mergeInto(lower, voice, false);
        // It has a place of its own only for notes. Rests would just fill the page.
        for (const event of voice.events) if (!sounding(event).length || event.isGrace) event.notes = [];
    }
    return { upper, lower, others: others.filter(v => v.events.some(e => e.notes.length)), broken: null, fifths: fifthsIn(state), time: readTime(state), beamBeat: beamBeatIn(state), length };
}

// ------------------------------------------------ Broken chords for guitar

/** In a broken chord, most notes are next to one that is this many semitones higher. */
const LEAP = 3;
/** From this share of the notes on, a bar counts as broken chords. In a tune, it is seldom more than 40%. */
const MANY = 0.5;
/** With fewer notes, there is no telling. */
const ENOUGH = 8;

const topOf = (event: Event) => Math.max(...sounding(event).map(n => midiOf(n)!));

/** Music for guitar often has the melody and broken chords in one voice. Finds the bars with those, and which notes are not the melody. */
function findBroken(bars: Bar[]) {
    const played = bars.map(bar => (bar.upper?.events ?? []).filter(e => !e.isGrace && sounding(e).length));
    const events = played.flat();
    // The rest of a tied note is no note of its own.
    const goesOn = new Set(events.filter((e, i) => i > 0 && topOf(e) === topOf(events[i - 1]) && sounding(e).some(n => midiOf(n) === topOf(e) && hasTie(n, 'stop'))));
    const begun = events.filter(e => !goesOn.has(e));
    const tops = begun.map(topOf);
    const low = new Set(begun.filter((_, i) => [tops[i - 1], tops[i + 1]].some(next => next >= tops[i] + LEAP)));
    for (const [i, event] of events.entries()) if (goesOn.has(event) && low.has(events[i - 1])) low.add(event);
    const filling = new Set<Event>();
    for (const i of bars.keys()) {
        // One bar alone has too few notes to tell.
        const around = played.slice(Math.max(0, i - 1), i + 2).flat();
        if (around.length < ENOUGH || around.filter(e => low.has(e)).length < MANY * around.length) continue;
        const own = played[i].filter(e => low.has(e));
        // There is always some melody.
        const top = own.length === played[i].length ? Math.max(...own.map(topOf)) : Infinity;
        for (const event of own) if (topOf(event) < top) filling.add(event);
    }
    // Tied notes stay together, also across a bar line.
    const keepBoth = (a: Event, b: Event) => goesOn.has(b) && filling.has(a) !== filling.has(b) && [a, b].forEach(e => filling.delete(e));
    for (let i = 1; i < events.length; i++) keepBoth(events[i - 1], events[i]);
    for (let i = events.length - 1; i > 0; i--) keepBoth(events[i - 1], events[i]);
    for (const [i, bar] of bars.entries()) bar.broken = new Set(played[i].filter(e => filling.has(e)));
}

/**
 * Gives the melody a voice of its own, in which each note lasts until the next one. The
 * rest becomes the lower voice, or is left out if there already is one.
 */
function separate(bar: Bar) {
    if (!bar.upper || !bar.broken) return;
    const { broken } = bar;
    const { name, events } = bar.upper;
    if (!bar.lower) {
        // Also what is plucked together with the melody. As a copy, because the melody will get another length.
        const lower = events.flatMap(e => {
            const notes = sounding(e).sort(byPitch);
            return e.isGrace ? [] : broken.has(e) ? [e] : notes.length > 1 ? [{ ...e, notes: notes.slice(0, -1).map(n => n.cloneNode(true) as Element) }] : [];
        });
        if (lower.length) bar.lower = { name: `${name}b`, events: lower };
    }
    if (!broken.size) return;
    // A grace note goes with the note after it.
    const melody = events.filter((e, i) => sounding(e).length && !broken.has((e.isGrace && events.slice(i).find(next => !next.isGrace)) || e));
    const [model] = events.flatMap(sounding);
    const canBeWritten = (...times: number[]) => times.every(t => t % (QUARTER / 8) === 0);
    const long: Event[] = [];
    let now = 0;
    /** What is silent now, in the rhythm of the notes that were there. */
    let silent: Event[] = [];
    const rest = (until: number) => {
        // Triplets have to stay what they are.
        long.push(...(canBeWritten(now, until) ? silence(now, until, model) : silent));
        silent = [];
        now = until;
    };
    for (const event of events) {
        const end = event.start + event.length;
        if (!melody.includes(event)) {
            if (event.isGrace || end <= now) continue;
            const note = make(model, 'note');
            note.append(make(note, 'rest'));
            if (event.notes.length) copyLength(event.notes[0], note);
            silent.push(event.start >= now && event.notes.length ? { ...event, notes: [note] } : { start: Math.max(now, event.start), length: end - Math.max(now, event.start), notes: [], isGrace: false });
            continue;
        }
        if (event.start > now) rest(event.start);
        long.push(event);
        if (event.isGrace) continue;
        const next = melody.find(e => !e.isGrace && e.start > event.start)?.start ?? bar.length;
        const longer = closestLength(next - event.start);
        if (canBeWritten(event.start, next) && unitsOf(longer) > event.length && !sounding(event).some(n => hasTie(n, 'start'))) {
            for (const note of event.notes) {
                removeNotation(note, 'tuplet');
                remove(note, 'time-modification');
            }
            setLength(event, longer);
        }
        now = event.start + event.length;
    }
    if (now < bar.length) rest(bar.length);
    bar.upper = { name, events: long };
    beamAgain(bar.upper, bar.beamBeat);
}

// ------------------------------------------------------------ Simple version

/** Leaves only the melody in the upper voice: its top notes, without broken chords. */
function keepMelody(bar: Bar) {
    separate(bar);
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

/** A note of the original, as it sounds. Read early, because the element will change. */
interface Original {
    note: Element;
    midi: number;
    line: number;
    alter: number;
}

interface Note extends Original {
    role: 'melody' | 'bass' | 'inner';
    /** Part of a broken chord, so that there should not be a gap instead. */
    isBroken: boolean;
    isLower: boolean;
    length: number;
    /** Tied to the note before, or to the one after. */
    isTiedBack: boolean;
    isTiedOn: boolean;
}

/** The notes of a bar, read once, because many keys are tried on them. */
interface Reading {
    graces: Original[];
    /** Of the left hand. */
    lowest: number;
    length: number;
    moments: { start: number; notes: Note[] }[];
}

interface Music {
    bars: Reading[];
    /** Whether the original is for guitar or ukulele. Not so for a melody next to chords to strum, which is for a voice. */
    wasForStrings: boolean;
}

function readNotes(bar: Bar): Reading {
    const graces: Reading['graces'] = [];
    const moments = new Map<number, Note[]>();
    let lowest = Infinity;
    for (const voice of voicesOf(bar)) {
        for (const event of voice.events) {
            const notes = sounding(event).map(note => ({ note, midi: midiOf(note)!, line: lineOf(note)!, alter: alterOf(note) })).sort((a, b) => a.midi - b.midi);
            if (!notes.length) continue;
            if (voice === bar.lower) lowest = Math.min(lowest, notes[0].midi);
            if (event.isGrace) {
                // Of these, only the melody can stay.
                if (voice === bar.upper) graces.push(notes.at(-1)!);
                continue;
            }
            if (!moments.has(event.start)) moments.set(event.start, []);
            const isBroken = !!bar.broken?.has(event);
            for (const [i, original] of notes.entries()) {
                const { note } = original;
                const role = isBroken ? 'inner' : voice === bar.upper && i === notes.length - 1 ? 'melody' : voice === bar.lower && i === 0 ? 'bass' : 'inner';
                moments.get(event.start)!.push({ ...original, role, isBroken, isLower: voice === bar.lower, length: event.length, isTiedBack: hasTie(note, 'stop'), isTiedOn: hasTie(note, 'start') });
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

/** What a note becomes. "original" is the note that it is in some octave. In a gap of a broken chord, that is another one. */
interface Choice {
    pitch: number;
    original: Original;
}

interface Result {
    /** Those that are left out are missing. */
    pitches: Map<Element, Choice>;
    /** Shares from 0 to 1. */
    melody: number;
    bass: number;
    all: number;
    /** The notes that begin together, as they are played. */
    groups: number[][];
    times: Times[];
}

/** Finds a pitch for the notes that stay, moved by some semitones. */
function choose({ bars, wasForStrings }: Music, semitones: number, target: Target): Result {
    const { lowest, highest } = target;
    const hand = (notes: number[]) => handOn(target, notes);
    const count = { melody: 0, bass: 0, all: 0, melodyKept: 0, bassKept: 0 };
    const pitches = new Map<Element, Choice>();
    const groups: number[][] = [];
    const times: Times[] = [];
    let barStart = 0;
    /** By the pitch in the original: what became of notes that go on. */
    let tied = new Map<number, Choice | null>();
    for (const bar of bars) {
        let held: Held[] = [];
        for (const original of bar.graces) {
            const pitch = original.midi + semitones;
            if (pitch >= lowest && pitch <= highest) pitches.set(original.note, { pitch, original });
        }
        // Notes that are too low move up together with the rest of the left hand, so that broken chords keep their shape.
        // The bass of a guitar is a single line, in which each note finds its own place.
        const up = wasForStrings ? 0 : Math.max(0, Math.ceil((lowest - bar.lowest - semitones) / 12) * 12);
        // But not above the melody, also while that is silent.
        const top = Math.max(...bar.moments.flatMap(m => m.notes).filter(n => n.role === 'melody').map(n => n.midi)) + semitones;
        const mayBe = (pitch: number, from: number) => pitch <= from + semitones || top === -Infinity || pitch <= top;
        const goesOn = new Map<number, Choice | null>();
        for (const { start, notes } of bar.moments) {
            held = held.filter(h => h.end > start);
            const chosen: number[] = [];
            const ends: number[] = [];
            const finish = (own: Note, pitch: number | null, original: Original = own) => {
                const { note, midi, length, role, isTiedOn } = own;
                if (isTiedOn) goesOn.set(midi, pitch === null ? null : { pitch, original });
                if (pitch === null) return;
                pitches.set(note, { pitch, original });
                chosen.push(pitch);
                ends.push(barStart + start + length);
                if (role !== 'inner') held.push({ pitch, end: start + length, isMelody: role === 'melody' });
            };
            const waiting = notes.filter(note => {
                // What was left out stays out.
                const before = [goesOn, ...(start === 0 ? [tied] : [])].find(t => t.has(note.midi));
                if (!note.isTiedBack || !before) return true;
                const choice = before.get(note.midi);
                finish(note, choice?.pitch ?? null, choice?.original);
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
                const options = [0, 12, -12, 24, ...(wasForStrings ? [36] : [])].map(o => midi + semitones + (isLower ? up : 0) + o).filter(p => p > above && p < melody && mayBe(p, midi) && !chosen.includes(p));
                if (!options.length) return null;
                // A long bass of a guitar gives way to the notes above it.
                const long = held.filter(h => h.isMelody || !wasForStrings).map(h => h.pitch);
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
            for (const note of inner) {
                let pitch = place(note, false, bass < highest && !wasForStrings ? bass : undefined);
                let other: Note | undefined;
                if (pitch === null && note.isBroken && !chosen.length) {
                    // The nearest note that has a place, so that the fingers go on as before.
                    const far = (m: { start: number }) => Math.abs(m.start - start);
                    const near = [...bar.moments].sort((a, b) => far(a) - far(b) || a.notes[0].midi - b.notes[0].midi);
                    other = near.flatMap(m => m.notes).find(n => place(n, false) !== null);
                    if (other) pitch = place(other, false);
                }
                finish(note, pitch, other);
            }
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
function ease(music: Music, semitones: number, target: Target): number {
    const { melody, bass, all, groups, times } = choose(music, semitones, target);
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
function keysToPick(music: Music, fifths: number, mode: Mode, target: Target): number[] {
    const original = best(music, [0, 12, -12], target);
    if (isEasyKey(target, fifths, mode) && !music.wasForStrings) return [original.semitones];
    const other = best(music, Array.from({ length: 23 }, (_, i) => i - 11).filter(s => isEasyKey(target, moveKey(fifths, s), mode)), target);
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

const moveAll = ({ bars }: Music, semitones: number) =>
    new Map<Element, Choice>(bars.flatMap(bar => [...bar.graces, ...bar.moments.flatMap(m => m.notes)]).map(original => [original.note, { pitch: original.midi + semitones, original }]));

const best = (music: Music, choices: number[], target: Target) =>
    choices.map(semitones => ({ semitones, ease: ease(music, semitones, target) })).reduce((a, b) => (b.ease > a.ease ? b : a));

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

/** Lines from one note to another. */
const curves = ['slur', 'slide', 'glissando'];

function setRest(note: Element) {
    for (const name of ['tied', ...curves, 'technical', 'articulations', 'ornaments', 'arpeggiate', 'fermata', 'dynamics']) removeNotation(note, name);
    remove(note, 'chord', 'pitch', 'tie', 'accidental', 'stem', 'notehead', 'beam', 'lyric');
    insert(note, make(note, 'rest'));
}

/** Leaves the chosen notes of an event. Returns whether it became a rest. */
export function keepNotes(event: Event, pitches: Map<Element, Choice>, fifths: number, semitones: number): boolean {
    if (!sounding(event).length) return false;
    const [first] = event.notes;
    const kept = event.notes.filter(n => pitches.has(n)).sort((a, b) => pitches.get(b)!.pitch - pitches.get(a)!.pitch);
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
        const { pitch, original } = pitches.get(note)!;
        const { line, alter } = transpose(original.line, original.alter, fifths, semitones);
        // Notes that changed their octave are off by twelve.
        const octaves = Math.round((pitch - original.midi - semitones) / 12);
        setPitch(note, line + 7 * octaves, alter);
        remove(note, 'chord', 'accidental', 'stem', 'instrument');
        // Fingers, strings and frets for the original instrument.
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

const isElement = (e: Extra) => e.node.nodeType === 1;
const controls = ['tempo', 'dacapo', 'dalsegno', 'segno', 'coda', 'tocoda', 'fine'];

/** Repeats, jumps and speeds count for all parts, but may be written in only one of them. The others are about to go. */
function signsFromOthers(own: Extra[], others: Extra[]): Extra[] {
    const kindsOf = ({ at, node }: Extra) => {
        const el = node as Element;
        if (el.tagName === 'barline') return all(el, 'repeat').length || all(el, 'ending').length ? [`barline ${el.getAttribute('location') ?? 'right'}`] : [];
        const sounds = el.tagName === 'sound' ? [el] : all(el, 'sound');
        const isSpeed = all(el, 'metronome').length > 0 || all(el, 'words').some(w => isTempoMark(w.textContent ?? ''));
        // The speed can change more than once in a bar.
        return controls.filter(name => (name === 'tempo' && isSpeed) || sounds.some(s => s.hasAttribute(name))).map(name => (name === 'tempo' ? `${name} ${at}` : name));
    };
    const known = new Set(own.filter(isElement).flatMap(kindsOf));
    let result = [...own];
    for (const extra of others.filter(isElement)) {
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

/** "semitones" is null for the key that suits the instrument best. The versions can lie in different octaves. "mark" is the speed mark printed on the page, for scans. "strumming" has what the user has chosen for chords to strum, in the original key. "from" is the instrument that the piece is for. */
export function arrange(source: string, instrument: StringInstrument, version: Version, semitones: number | null, mark = '', strumming?: Strumming, from: Instrument = 'piano'): Arrangement {
    const target = targets[instrument];
    const { score, strumming: printed, wasForStrings } = readSource(source, from);
    const isPlayed = (part: Element) => all(part, 'pitch').length > 0;
    const used = score.parts.flatMap((part, p) => (isPlayed(part) ? [p] : []));
    if (!used.length) throw new Error('There are no notes to arrange.');
    const parts = used.map(p => score.bars[p]);
    const staves = parts.map(measures => Math.max(1, ...measures.flatMap(m => children(m, 'note')).map(staffOf)));

    // With fewer notes, the guess would be another one.
    const tempo = suggestTempo(score.bars, mark);
    // Before the notes change.
    const lines = wasForStrings ? linesIn(parts[0]) : [];
    const signs = parts[0].map((measure, i) => dropDoubleSigns(signsFromOthers(readBar(measure).extras, score.bars.filter(b => b !== parts[0]).flatMap(b => readBar(b[i]).extras))));
    const strummed = version === 'strum' && (strumming ?? printed ?? { pattern: 'folk', chords: chordsOf(parts) });
    const bars = statesIn(parts[0]).map((state, i) => takeApart(parts.map(measures => measures[i]), staves, state, wasForStrings));
    if (wasForStrings) findBroken(bars);
    if (version === 'simple') for (const bar of bars) simplify(bar);
    const { fifths } = bars[0];
    const mode = findMode(parts, bars.findLast(b => b.upper || b.lower)!);
    if (strummed) {
        for (const bar of bars) {
            keepMelody(bar);
            bar.lower = null;
        }
    }
    const music = { bars: bars.map(readNotes), wasForStrings };

    const keys: Key[] = (strummed ? keysToStrum(strummed, instrument, strumming ? semitones : null) : keysToPick(music, fifths, mode, target)).map(semitones => ({ semitones, name: keyName(moveKey(fifths, semitones), mode) }));
    const chosenKey = keys.find(k => semitones !== null && (k.semitones - semitones) % 12 === 0) ?? keys.at(-1)!;

    const pitches = strummed ? moveAll(music, chosenKey.semitones) : choose(music, chosenKey.semitones, target).pitches;
    const part = score.parts[used[0]];
    for (const [i, bar] of bars.entries()) {
        const measure = parts[0][i];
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
        else shown.push(readBar(measure).voices.find(v => v.events.every(e => e.notes.every(isRest)) && barLength({ voices: [v], extras: [] }) >= bar.length) ?? { name: '1', events: silence(0, bar.length, measure) });
        for (const note of shown.flatMap(v => v.events).flatMap(e => e.notes)) remove(note, 'staff');
        writeBar(measure, { voices: shown, extras: signs[i] });
        cleanSigns(measure, bar.fifths, chosenKey.semitones);
        // The names of the chords go to the strummed part.
        if (strummed) remove(measure, 'harmony');
    }
    // The notes are in the file as they sound.
    writeSign(parts[0][0], trebleClef(part, strummed ? 0 : instruments[instrument].octaves), null);
    if (mark) parts[0][0].prepend(wordsFor(part, mark));
    for (const other of score.parts) if (other !== part) other.remove();
    part.replaceChildren(...parts[0]);
    for (const ends of lines) if (!ends.every(el => part.contains(el))) for (const el of ends) el.remove();
    const [list] = all(score.doc.documentElement, 'part-list');
    list?.replaceChildren(partEntry(list, part.getAttribute('id') ?? 'P1', instrument));
    if (strummed) addStrumming(score.doc, instrument, { ...strummed, chords: strummed.chords.map(p => ({ ...p, chord: moveChord(p.chord, chosenKey.semitones) })) });
    return { xml: writeScore(score.doc), keys, semitones: chosenKey.semitones, tempo, ...(strumming && strummed && { strumming }) };
}

/** Both ends of each slur and slide. If one of them goes, the other would find a partner far away. */
export function linesIn(measures: Element[]): [Element, Element][] {
    const open = new Map<string, Element>();
    const found: [Element, Element][] = [];
    for (const note of measures.flatMap(m => children(m, 'note'))) {
        const nameOf = (line: Element) => `${line.tagName} ${textOf(note, 'voice')} ${line.getAttribute('number') ?? 1}`;
        const lines = curves.flatMap(name => all(note, name));
        // One can end on the note where the next one begins.
        for (const line of lines.filter(s => s.getAttribute('type') === 'stop')) {
            const start = open.get(nameOf(line));
            if (start) found.push([start, line]);
            open.delete(nameOf(line));
        }
        for (const line of lines.filter(s => s.getAttribute('type') === 'start')) open.set(nameOf(line), line);
    }
    return found;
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

export function wordsFor(parent: Element, mark: string): Element {
    const direction = make(parent, 'direction');
    direction.setAttribute('placement', 'above');
    const type = make(direction, 'direction-type');
    type.append(make(type, 'words', mark));
    direction.append(type);
    return direction;
}

interface Source {
    /** Has each note once, and written as it sounds. Without the part with chords to strum. */
    score: Score;
    strumming: Strumming | null;
    wasForStrings: boolean;
}

function readSource(source: string, from: Instrument): Source {
    const score = parseScore(source);
    const { doc, parts, bars } = score;
    const strumming = strummingIn(score);
    const wasForStrings = hasStrings(from) && !strumming;
    if (strumming) parts[0].remove();
    // Many programs write speeds, jumps and the names of chords only for the staff on top, which may be the tablature.
    const signs = wasForStrings && all(doc.documentElement, 'sign').some(s => s.textContent?.trim() === 'TAB') ? bars.map(measures => measures.map(m => copyExtras(m))) : [];
    if (wasForStrings) dropTablature(doc.documentElement);
    const kept = parts.flatMap((part, p) => (part.parentElement ? [p] : []));
    for (const p of kept) soundAsWritten(bars[p], wasForStrings ? shiftOf(parts[p], from) : 0);
    if (signs.length && kept.length) keepSigns(bars[kept[0]], signs);
    return { score: { doc, parts: kept.map(p => parts[p]), bars: kept.map(p => bars[p]) }, strumming, wasForStrings };
}

const copyExtras = (measure: Element): Extra[] =>
    readBar(measure)
        .extras.filter(isElement)
        .map(({ at, node }) => ({ at, node: node.cloneNode(true) }));

/** Adds what is missing in these bars of the signs from before. "signs" has them for each bar of each part. */
function keepSigns(measures: Element[], signs: Extra[][][]) {
    const isName = ({ node }: Extra) => (node as Element).tagName === 'harmony';
    const named = measures.some(m => children(m, 'harmony').length) ? [] : (signs.find(part => part.some(extras => extras.some(isName))) ?? []);
    for (const [i, measure] of measures.entries()) {
        const bar = readBar(measure);
        const extras = signsFromOthers(bar.extras, signs.flatMap(part => part[i]));
        extras.push(...(named[i]?.filter(isName) ?? []));
        if (extras.some(e => !bar.extras.includes(e))) writeBar(measure, { ...bar, extras });
    }
}

/** Writes the notes of a clarinet, for example, as they sound. "shift" counts until the file gives another one. */
function soundAsWritten(measures: Element[], shift: number) {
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
