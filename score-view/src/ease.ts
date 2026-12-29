/**
 * Makes a piano piece easier: chords that a hand can reach, with fewer notes, and an
 * accompaniment with fewer of them. The melody and the bass stay. Everything else in the
 * file is left alone.
 */
import { alterOf, type Bar, barLength, beamAgain, canBeWritten, closestLength, type Event, firstStaff, handOver, hasTie, keepNotes, lengthOf, lineOf, meanPitch, midiOf, type Place, put, readBar, setLength, setPitch, silence, sounding, staffOf, stavesIn, type Voice, writeBar } from './bar';
import { linesIn, tidyCurves, tidyTies, tiesIn } from './lines';
import type { Eased, Easing } from './messages';
import { parseScore, type Score, writeScore } from './score';
import { barLengthIn, beamBeatIn, beatsOf, readTime, type State, statesIn, wordsFor } from './signs';
import { suggestTempo } from './tempo';
import { all, children, make, textOf } from './xml';

/** The notes of one hand: a staff of a part. */
interface Staff {
    /** The bars of the part. */
    measures: Element[];
    /** Null if the part has only one. */
    staff: number | null;
}

/** Two staves that one person plays. */
interface Player {
    right: Staff;
    left: Staff | null;
}

const isIn = ({ staff }: Staff, note: Element) => staff === null || staffOf(note) === staff;

const stavesOf = ({ right, left }: Player) => (left ? [right, left] : [right]);

/** Next to a singer, only the piano gets easier. In some files and scans, each hand has a part of its own. */
function findPlayers({ parts, bars }: Score): Player[] {
    const played = parts.flatMap((part, p) => (all(part, 'pitch').length ? [bars[p]] : []));
    const pianos = played.filter(measures => stavesIn(measures) > 1);
    if (pianos.length) return pianos.map(measures => ({ right: { measures, staff: 1 }, left: { measures, staff: 2 } }));
    if (played.length === 2) return [{ right: { measures: played[0], staff: null }, left: { measures: played[1], staff: null } }];
    return played.map(measures => ({ right: { measures, staff: null }, left: null }));
}

// ------------------------------------------------------- Choosing the notes of a hand

/** Merged from a broken chord, more would be hard to play. */
const MERGED = { reach: 12, notes: 3 };
/** Below this pitch, notes that lie closer together than this sound muddy. */
const LOW = { below: 52, distance: 7 };
/** What an interval above the bass says about the chord. The third makes it major or minor, and nobody misses the fifth. */
const worth: Record<number, number> = { 3: 1.5, 4: 1.5, 10: 1, 11: 1 };

interface Task {
    isLeft: boolean;
    /** What to choose from. */
    struck: number[];
    /** What the hand still holds. */
    held: number[];
    /** What the other hand plays at the same time. */
    others: number[];
    reach: number;
    notes: number;
    /** The note of the melody, if it is not on the outside of the hand. */
    tune?: number;
    /** For notes from several moments: those of the first one. Others that lie too close to them only pass by. */
    first?: number[];
}

const classOf = (pitch: number) => pitch % 12;

/** Where each of the struck notes goes: to a pitch in reach, or null if it is left out. */
export function chooseNotes({ isLeft, struck, held, others, reach, notes, tune, first }: Task): Map<number, number | null> {
    const result = new Map<number, number | null>(struck.map(p => [p, null]));
    const outer = isLeft ? Math.min : Math.max;
    const passes = (p: number) => !!first && !first.includes(p) && first.some(f => Math.abs(p - f) < 3);
    struck = struck.filter(p => !passes(p));
    // The bass can sound on with the pedal while the hand goes up, but a long note of the melody has to be held.
    const near = held.filter(p => !isLeft || Math.abs(p - Math.min(...struck)) <= reach);
    const edge = outer(...struck, ...near);
    const kept = near.filter(p => Math.abs(p - edge) <= reach);
    const keep = (from: number, to: number) => {
        result.set(from, to);
        // Both voices of a hand can have the same note.
        if (!kept.includes(to)) kept.push(to);
    };
    // The melody or the bass stays in any case.
    for (const p of struck) if (p === edge || kept.includes(p)) keep(p, p);
    const inner = isLeft ? Math.max(...struck) : Math.min(...struck);
    const bass = Math.min(...struck, ...held, ...others);

    const options = () =>
        struck
            .filter(p => result.get(p) === null)
            .flatMap(from => {
                const isFar = Math.abs(from - edge) > reach;
                const octaves = Math.ceil((Math.abs(from - edge) - reach) / 12);
                const to = isFar ? from + (isLeft ? -12 : 12) * octaves : from;
                const distance = Math.min(...kept.map(p => Math.abs(p - to)));
                const isNew = !kept.some(p => classOf(p) === classOf(to));
                if (distance === 0 || (isLeft ? to < edge : to > edge)) return [];
                if (isFar && (!isNew || distance < 3 || (isLeft && to < LOW.below && to - edge < LOW.distance))) return [];
                if (first && !first.includes(from) && distance < 3) return [];
                // A hand that plays alone has both the melody and the bass.
                const isOuter = from === tune || (from === inner && !others.length && !first);
                const value =
                    (isOuter ? 10 : 0) +
                    (first?.includes(from) ? 1 : 0) +
                    (isNew ? 4 : 0) +
                    (others.some(p => classOf(p) === classOf(to)) ? 0 : 2) +
                    (isFar ? 0 : 1) +
                    (worth[classOf(to - bass + 120)] ?? 0);
                return [{ from, to, value }];
            })
            .sort((a, b) => b.value - a.value);
    while (kept.length < notes) {
        const [best] = options();
        if (!best) break;
        keep(best.from, best.to);
    }
    return result;
}

// ------------------------------------------------------------ Fewer notes in time

/** Where the hand may play again: on each beat, or only on the main ones. From the start of the bar to its end. */
function windowsOf(state: State, length: number, isFirst: boolean, rhythm: 'beat' | 'main'): number[] {
    const { beat, count } = beatsOf(readTime(state));
    const mainBeats = count >= 4 && count % 2 === 0 ? count / 2 : count;
    const size = rhythm === 'beat' ? beat : mainBeats * beat;
    // An upbeat belongs to the end of a bar.
    const missing = isFirst ? Math.max(0, (barLengthIn(state) ?? length) - length) : 0;
    const starts = [0];
    for (let at = size - (missing % size); at < length; at += size) if (at > 0) starts.push(at);
    return [...starts, length];
}

const isAcross = (event: Event, time: number) => event.start < time && event.start + event.length > time;
const startsIn = (event: Event, from: number, to: number) => event.start >= from && event.start < to;
const isAttack = (event: Event) => sounding(event).some(n => !hasTie(n, 'stop'));

interface Limits {
    reach: number;
    notes: number;
}

/** One chord for all that a voice plays from one time to another, with rests around it. */
function mergeEvents(events: Event[], from: number, to: number, isLeft: boolean, { reach, notes }: Limits, model: Element): Event[] {
    const attacks = events.filter(e => startsIn(e, from, to) && isAttack(e));
    const isHeldOver = events.some(e => sounding(e).length && isAcross(e, from));
    // Without a new note, one from before goes on.
    const sources = attacks.length ? attacks : events.filter(e => sounding(e).length && (startsIn(e, from, to) || isAcross(e, from)));
    if (!sources.length) return silence(from, to, model);

    const byPitch = new Map(sources.flatMap(sounding).map(n => [midiOf(n)!, n]));
    const chosen = chooseNotes({
        isLeft,
        struck: [...byPitch.keys()],
        held: [],
        others: [],
        reach: Math.min(reach, MERGED.reach),
        notes: Math.min(notes, MERGED.notes),
        first: sounding(sources[0]).map(n => midiOf(n)!)
    });
    const places = [...chosen].flatMap(([p, pitch]) => (pitch === null ? [] : [{ note: byPitch.get(p)!, pitch, octaves: (pitch - p) / 12 }])).sort((a, b) => b.pitch - a.pitch);
    const start = attacks.length && !isHeldOver && canBeWritten(attacks[0].start - from) ? attacks[0].start : from;
    const chord: Event = { start, length: 0, isGrace: false, notes: places.map(({ note, octaves }) => copyPitch(note, octaves)) };
    setLength(chord, closestLength(Math.min(to, lengthOf(sources)) - start));
    return [...silence(from, start, model), chord, ...silence(start + chord.length, to, model)];
}

/** Gives a voice of the accompaniment one chord in each window that had more. Returns whether anything changed. */
function thinVoice(voice: Voice, windows: number[], isLeft: boolean, limits: Limits, hasMelody: (from: number, to: number) => boolean): boolean {
    const timed = voice.events.filter(e => !e.isGrace);
    const [model] = timed.flatMap(sounding);
    const end = windows.at(-1)!;
    const result: Event[] = [];
    let hasChanged = false;
    /** Windows with a note across the border between them go together. */
    let group: [number, number][] = [];
    for (const [i, to] of windows.slice(1).entries()) {
        group.push([windows[i], to]);
        if (to < end && timed.some(e => isAcross(e, to))) continue;
        const [from] = group[0];
        const isBusy = group.some(([start, stop]) => timed.filter(e => startsIn(e, start, stop) && isAttack(e)).length > 1);
        if (isBusy && hasMelody(from, to)) {
            hasChanged = true;
            for (const [start, stop] of group) result.push(...mergeEvents(timed, start, stop, isLeft, limits, model));
        }
        // With the grace notes at the end of the bar.
        else result.push(...voice.events.filter(e => startsIn(e, from, to) || (e.start === to && to === end)));
        group = [];
    }
    if (hasChanged) voice.events = result;
    return hasChanged;
}

function copyPitch(note: Element, octaves: number): Element {
    const copy = make(note, 'note');
    setPitch(copy, lineOf(note)! + 7 * octaves, alterOf(note));
    return copy;
}

/** The notes of a new event need the voice and the staff of the old ones, and all but the first belong to a chord. */
function finishNotes(voice: Voice, known: Set<Element>, staff: string) {
    for (const event of voice.events) {
        for (const [i, note] of event.notes.entries()) {
            if (known.has(note)) continue;
            put(note, 'voice', voice.name);
            if (staff) put(note, 'staff', staff);
            if (i) put(note, 'chord', '');
        }
    }
}

interface HandVoice {
    voice: Voice;
    isLeft: boolean;
}

/** Usually the upper voice of the right hand. Null if only the left hand plays. */
function findMelody(voices: HandVoice[]): Voice | null {
    const highest = (some: HandVoice[]) => some.sort((a, b) => meanPitch(b.voice) - meanPitch(a.voice))[0]?.voice ?? null;
    const right = voices.filter(v => !v.isLeft);
    // Chords after the beat accompany a tune in the left hand, of single notes on the beat.
    const isAfterBeat = ({ voice: { events } }: HandVoice) => !sounding(events[0]).length && events.every(e => sounding(e).length !== 1);
    const isTune = ({ voice: { events } }: HandVoice) => sounding(events[0]).length === 1 && events.every(e => sounding(e).length <= 1);
    return (right.length && right.every(isAfterBeat) && highest(voices.filter(v => v.isLeft && isTune(v)))) || highest(right);
}

/** What the two hands play in a bar. */
function voicesOf({ left }: Player, bar: number, contents: Map<Element, Bar>): HandVoice[] {
    return [...contents].flatMap(([measure, content]) =>
        content.voices.flatMap(voice => {
            const [note] = voice.events.flatMap(sounding);
            return note ? [{ voice, isLeft: !!left && left.measures[bar] === measure && isIn(left, note) }] : [];
        })
    );
}

const readBars = (player: Player, bar: number) => new Map(stavesOf(player).map(s => [s.measures[bar], readBar(s.measures[bar])]));

function thinBar(player: Player, bar: number, state: State, limits: Limits, rhythm: 'beat' | 'main'): boolean {
    const contents = readBars(player, bar);
    const length = Math.max(...[...contents.values()].map(barLength));
    if (!length) return false;
    const windows = windowsOf(state, length, bar === 0, rhythm);
    const voices = voicesOf(player, bar, contents);
    const melody = findMelody(voices);
    if (!melody) return false;
    const hasMelody = (from: number, to: number) => melody.events.some(e => sounding(e).length && e.start < to && (e.isGrace ? e.start >= from : e.start + e.length > from));

    let hasChanged = false;
    for (const { voice, isLeft } of voices) {
        if (voice === melody) {
            // Between the beats, the melody goes on alone.
            for (const event of voice.events) {
                const played = sounding(event);
                if (event.isGrace || windows.includes(event.start) || played.length < 2) continue;
                const top = played.reduce((a, b) => (midiOf(b)! > midiOf(a)! ? b : a));
                if (top !== event.notes[0]) handOver(event.notes[0], top);
                for (const el of children(top, 'chord')) el.remove();
                event.notes = [top];
                hasChanged = true;
            }
            continue;
        }
        const known = new Set(voice.events.flatMap(e => e.notes));
        const staff = textOf([...known][0], 'staff') && String(firstStaff(voice));
        if (!thinVoice(voice, windows, isLeft, limits, hasMelody)) continue;
        finishNotes(voice, known, staff);
        beamAgain(voice, beamBeatIn(state));
        hasChanged = true;
    }
    if (hasChanged) for (const [measure, content] of contents) writeBar(measure, content);
    return hasChanged;
}

// ---------------------------------------------------------- Chords that fit the hand

/** A tied note goes where its beginning went. By the pitch in the file, for each hand. */
type Ties = Map<number, number | null>;

interface Played {
    note: Element;
    midi: number;
    event: Event;
}

/** The notes of a hand in a bar, by the time when they start. Each grace note has a time of its own. */
function momentsOf(events: Event[], staff: Staff): Played[][] {
    const moments = new Map<string | number, Played[]>();
    for (const [i, event] of events.entries()) {
        const notes = sounding(event).filter(n => isIn(staff, n));
        const at = event.isGrace ? `grace ${i}` : event.start;
        if (notes.length) moments.set(at, [...(moments.get(at) ?? []), ...notes.map(note => ({ note, midi: midiOf(note)!, event }))]);
    }
    return [...moments.values()].sort((a, b) => a[0].event.start - b[0].event.start);
}

function fitBar(player: Player, bar: number, state: State, limits: Limits, ties: { right: Ties; left: Ties }): boolean {
    const contents = readBars(player, bar);
    const melody = findMelody(voicesOf(player, bar, contents));
    const chosen = new Map<Element, number | null>();
    const hands = (['left', 'right'] as const).flatMap(name => {
        const staff = player[name];
        return staff ? [{ name, moments: momentsOf(contents.get(staff.measures[bar])!.voices.flatMap(v => v.events), staff) }] : [];
    });
    for (const { name, moments } of hands) {
        const own = ties[name];
        const other = hands.find(h => h.name !== name)?.moments.flat() ?? [];
        for (const moment of moments) {
            const { start, isGrace } = moment[0].event;
            const goesOn = moment.filter(({ note, midi }) => hasTie(note, 'stop') && own.has(midi));
            for (const { note, midi } of goesOn) chosen.set(note, own.get(midi)!);
            const struck = moment.filter(m => !goesOn.includes(m));
            if (struck.length) {
                const before = moments.flat().filter(({ event }) => !event.isGrace && isAcross(event, start));
                const held = isGrace ? [] : [...before, ...goesOn].flatMap(({ note }) => chosen.get(note) ?? []);
                // As chosen so far, or as written.
                const others = other
                    .filter(({ event }) => !event.isGrace && event.start <= start && event.start + event.length > start)
                    .flatMap(({ note, midi }) => (chosen.has(note) ? (chosen.get(note) ?? []) : midi));
                const tune = struck.find(m => melody?.events.includes(m.event) && m.event.notes.length === 1)?.midi;
                const pitches = chooseNotes({ isLeft: name === 'left', struck: [...new Set(struck.map(m => m.midi))], tune, held, others, ...limits });
                for (const { note, midi } of struck) chosen.set(note, pitches.get(midi)!);
            }
            for (const { note, midi } of moment) {
                if (hasTie(note, 'start')) own.set(midi, chosen.get(note)!);
                else own.delete(midi);
            }
        }
    }

    const places = new Map<Element, Place>();
    for (const [note, pitch] of chosen) if (pitch !== null) places.set(note, { line: lineOf(note)! + (7 * (pitch - midiOf(note)!)) / 12, alter: alterOf(note) });
    const isChanged = (event: Event) => sounding(event).some(n => chosen.has(n) && chosen.get(n) !== midiOf(n));
    let hasChanged = false;
    for (const [measure, content] of contents) {
        let isTouched = false;
        for (const voice of content.voices) {
            const changed = voice.events.filter(isChanged);
            if (!changed.length) continue;
            isTouched = true;
            const gaps = changed.filter(event => keepNotes(event, places));
            voice.events = voice.events.filter(e => e.notes.length || !e.isGrace);
            if (gaps.length) beamAgain(voice, beamBeatIn(state));
        }
        if (!isTouched) continue;
        dropSilentVoices(content.voices);
        writeBar(measure, content);
        hasChanged = true;
    }
    return hasChanged;
}

/** A voice without notes only fills the staff with rests, unless it is the only one there. */
function dropSilentVoices(voices: Voice[]) {
    const isSilent = (voice: Voice) => !voice.events.some(e => sounding(e).length);
    const length = lengthOf(voices.flatMap(v => v.events));
    for (const voice of voices.filter(v => isSilent(v) && v.events.some(e => e.notes.length))) {
        const staff = firstStaff(voice);
        const isNeeded = !voices.some(v => !isSilent(v) && firstStaff(v) === staff && lengthOf(v.events) >= length);
        if (!isNeeded) voices.splice(voices.indexOf(voice), 1);
    }
}

// ----------------------------------------------------------------- Putting together

export function ease(source: string, { reach, notes, rhythm }: Easing, mark = ''): Eased {
    const score = parseScore(source);
    const players = findPlayers(score);
    if (!players.length) throw new Error('There are no notes in this piece.');
    const limits = { reach: reach ?? Infinity, notes: notes ?? Infinity };
    // With fewer notes, the guess would be another one.
    const tempo = suggestTempo(score.bars, mark);
    const changed = new Set<number>();
    for (const player of players) {
        const parts = [...new Set(stavesOf(player).map(s => s.measures))];
        const states = statesIn(player.right.measures);
        const known = parts.map(measures => ({ measures, ties: tiesIn(measures), lines: linesIn(measures) }));
        const tidy = () => {
            for (const { measures, ties, lines } of known) {
                tidyTies(measures, ties);
                tidyCurves(measures, lines);
            }
        };
        if (rhythm !== 'all') {
            for (const [bar, state] of states.entries()) if (thinBar(player, bar, state, limits, rhythm)) changed.add(bar);
            tidy();
        }
        const ties = { right: new Map(), left: new Map() };
        if (reach !== null || notes !== null) for (const [bar, state] of states.entries()) if (fitBar(player, bar, state, limits, ties)) changed.add(bar);
        tidy();
    }
    if (mark) score.bars[0][0].prepend(wordsFor(score.parts[0], mark));
    return { xml: writeScore(score.doc), tempo, changed: changed.size, bars: score.bars[0].length };
}
