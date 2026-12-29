/**
 * Makes a piano piece easier: chords that a hand can reach, with fewer notes, and an
 * accompaniment with fewer of them. The melody and the bass stay. Everything else in the
 * file is left alone.
 */
import { alterOf, type Bar, barLength, beamAgain, canBeWritten, closestLength, type Event, firstStaff, handOver, hasTie, keepNotes, lengthOf, lineOf, meanPitch, midiOf, type Place, put, readBar, setLength, setPitch, silence, sounding, staffOf, stavesIn, type Voice, writeBar } from './bar';
import { linesIn, tidyCurves, tidyTies, tiesIn } from './lines';
import type { Eased, Easing } from './messages';
import { isStrummed, parseScore, type Score, shortBars, writeScore } from './score';
import { barLengthIn, beamBeatIn, beatsOf, clefIn, clefName, readTime, type State, statesIn, wordsFor } from './signs';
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
function findPlayers(score: Score): Player[] {
    // Chords to strum are for another instrument.
    const parts = score.bars.slice(isStrummed(score.doc.documentElement) ? 1 : 0).filter(measures => measures.some(m => all(m, 'pitch').length));
    const pianos = parts.filter(measures => stavesIn(measures) > 1);
    // A singer can be on a staff above.
    if (pianos.length) return pianos.map(measures => ({ right: { measures, staff: stavesIn(measures) - 1 }, left: { measures, staff: stavesIn(measures) } }));
    const [right, left] = parts.slice(-2);
    if (parts.length === 2 || (left && clefName(clefIn(statesIn(left)[0], 1)) === 'bass')) return [{ right: { measures: right, staff: null }, left: { measures: left, staff: null } }];
    return parts.map(measures => ({ right: { measures, staff: null }, left: null }));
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
    /** The note of the melody, which can lie above the bass in the left hand. */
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
    let edge = outer(...struck, ...near);
    const kept = near.filter(p => Math.abs(p - edge) <= reach);
    const keep = (from: number, to: number) => {
        result.set(from, to);
        // Both voices of a hand can have the same note.
        if (!kept.includes(to)) kept.push(to);
    };
    if (isLeft && tune !== undefined && tune - edge > reach) {
        // The bass comes up to the melody, unless it would only double it.
        const moved = edge + 12 * Math.ceil((tune - edge - reach) / 12);
        if (struck.includes(edge) && moved < tune) keep(edge, moved);
        struck = struck.filter(p => p !== edge);
        edge = moved < tune ? moved : tune;
    }
    if (isLeft && tune !== undefined) keep(tune, tune);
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
function windowsOf(state: State, length: number, isUpbeat: boolean, rhythm: 'beat' | 'main'): number[] {
    const { beat, count } = beatsOf(readTime(state));
    const mainBeats = count >= 4 && count % 2 === 0 ? count / 2 : count;
    const size = rhythm === 'beat' ? beat : mainBeats * beat;
    // An upbeat belongs to the end of a bar.
    const missing = isUpbeat ? Math.max(0, (barLengthIn(state) ?? length) - length) : 0;
    const starts = [0];
    for (let at = size - (missing % size); at < length; at += size) if (at > 0) starts.push(at);
    return [...starts, length];
}

const isAcross = (event: Event, time: number) => event.start < time && event.start + event.length > time;
const startsIn = (event: Event, from: number, to: number) => event.start >= from && event.start < to;

interface Limits {
    reach: number;
    notes: number;
}

/** One chord for all that is played from one time to another, with rests around it. */
function mergeEvents(events: Event[], from: number, to: number, isLeft: boolean, { reach, notes }: Limits, isAttack: (e: Event) => boolean): Event[] {
    const attacks = events.filter(e => startsIn(e, from, to) && isAttack(e)).sort((a, b) => a.start - b.start);
    const heldOver = events.filter(e => sounding(e).length && (isAcross(e, from) || (e.start === from && !isAttack(e))));
    // Without a new note, one from before goes on.
    const sources = attacks.length ? attacks : heldOver;
    const [model] = events.flatMap(sounding);
    if (!sources.length) return silence(from, to, model);

    const byPitch = new Map(sources.flatMap(sounding).map(n => [midiOf(n)!, n]));
    const chosen = chooseNotes({
        isLeft,
        struck: [...byPitch.keys()],
        held: [],
        others: [],
        reach: Math.min(reach, MERGED.reach),
        notes: Math.min(notes, MERGED.notes),
        first: sources.filter(e => e.start === sources[0].start).flatMap(sounding).map(n => midiOf(n)!)
    });
    const places = [...chosen].flatMap(([p, pitch]) => (pitch === null ? [] : [{ note: byPitch.get(p)!, pitch, octaves: (pitch - p) / 12 }])).sort((a, b) => b.pitch - a.pitch);
    const start = !heldOver.length && canBeWritten(sources[0].start - from) ? sources[0].start : from;
    const chord: Event = { start, length: 0, isGrace: false, notes: places.map(({ note, octaves }) => copyPitch(note, octaves)) };
    setLength(chord, closestLength(Math.min(to, lengthOf(sources)) - start));
    return [...silence(from, start, model), chord, ...silence(start + chord.length, to, model)];
}

/**
 * Gives the accompaniment of a hand one chord in each window that had more. The chords go to the first
 * of its voices. "goesOn" tells whether a note is tied to one that is still there. Returns whether anything changed.
 */
function thinVoices(voices: Voice[], windows: number[], isLeft: boolean, limits: Limits, hasMelody: (from: number, to: number) => boolean, goesOn: (note: Element) => boolean): boolean {
    const timed = voices.flatMap(v => v.events).filter(e => !e.isGrace);
    const isAttack = (e: Event) => sounding(e).some(n => !goesOn(n));
    const end = windows.at(-1)!;
    const results = voices.map((): Event[] => []);
    let hasChanged = false;
    /** Windows with a note across the border between them go together. */
    let group: [number, number][] = [];
    for (const [i, to] of windows.slice(1).entries()) {
        group.push([windows[i], to]);
        if (to < end && timed.some(e => isAcross(e, to) || (e.start === to && sounding(e).some(goesOn)))) continue;
        const [from] = group[0];
        const strikes = group.map(([start, stop]) => new Set(timed.filter(e => startsIn(e, start, stop) && isAttack(e)).map(e => e.start)).size);
        if (Math.max(...strikes) > 1 && hasMelody(from, to)) {
            hasChanged = true;
            // While nothing new is played, the chord before goes on.
            const parts: [number, number][] = [];
            for (const [w, [start, stop]] of group.entries()) {
                if (strikes[w] || !parts.length) parts.push([start, stop]);
                else parts.at(-1)![1] = stop;
            }
            for (const [start, stop] of parts) results[0].push(...mergeEvents(timed, start, stop, isLeft, limits, isAttack));
            for (const other of results.slice(1)) other.push({ start: from, length: to - from, notes: [], isGrace: false });
        }
        // With the grace notes at the end of the bar.
        else for (const [v, { events }] of voices.entries()) results[v].push(...events.filter(e => startsIn(e, from, to) || (e.start === to && to === end)));
        group = [];
    }
    if (hasChanged) for (const [v, voice] of voices.entries()) voice.events = results[v];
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

/** Ties by the note that ends them, and the notes that were replaced so far. */
interface Replaced {
    starts: Map<Element, Element>;
    gone: Set<Element>;
}

function thinBar(player: Player, bar: number, state: State, isUpbeat: boolean, limits: Limits, rhythm: 'beat' | 'main', { starts, gone }: Replaced): boolean {
    const contents = readBars(player, bar);
    const length = Math.max(...[...contents.values()].map(barLength));
    if (!length) return false;
    const windows = windowsOf(state, length, isUpbeat, rhythm);
    const voices = voicesOf(player, bar, contents);
    const melody = findMelody(voices);
    if (!melody) return false;
    const hasMelody = (from: number, to: number) => melody.events.some(e => sounding(e).length && e.start < to && (e.isGrace ? e.start >= from : e.start + e.length > from));
    const goesOn = (note: Element) => hasTie(note, 'stop') && !gone.has(starts.get(note)!);

    let hasChanged = false;
    // Between the beats, the melody goes on alone.
    for (const event of melody.events) {
        const played = sounding(event);
        if (event.isGrace || windows.includes(event.start) || played.length < 2) continue;
        const top = played.reduce((a, b) => (midiOf(b)! > midiOf(a)! ? b : a));
        if (top !== event.notes[0]) handOver(event.notes[0], top);
        for (const el of children(top, 'chord')) el.remove();
        event.notes = [top];
        hasChanged = true;
    }
    for (const isLeft of [false, true]) {
        const own = voices.filter(v => v.isLeft === isLeft && v.voice !== melody).map(v => v.voice);
        if (!own.length) continue;
        const known = new Set(own.flatMap(v => v.events).flatMap(e => e.notes));
        const staff = textOf(own.flatMap(v => v.events).flatMap(sounding)[0], 'staff');
        if (!thinVoices(own, windows, isLeft, limits, hasMelody, goesOn)) continue;
        for (const voice of own) {
            finishNotes(voice, known, staff);
            beamAgain(voice, beamBeatIn(state));
        }
        const left = new Set(own.flatMap(v => v.events).flatMap(e => e.notes));
        for (const note of known) if (!left.has(note)) gone.add(note);
        hasChanged = true;
    }
    if (hasChanged) for (const [measure, content] of contents) writeBar(measure, { ...content, voices: content.voices.filter(v => v.events.some(e => e.notes.length)) });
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
                // A later note on the outside, while these are held, needs a finger too.
                const until = Math.max(...struck.map(m => m.event.start + m.event.length));
                const isLater = ({ midi, event, note }: Played) => event.start > start && event.start < until && !hasTie(note, 'stop') && struck.some(m => m.event.start + m.event.length > event.start && Math.abs(m.midi - midi) <= limits.reach);
                const notes = moments.some(m => m.some(isLater)) ? Math.max(1, limits.notes - 1) : limits.notes;
                const tune = struck.find(m => melody?.events.includes(m.event) && m.event.notes.length === 1)?.midi;
                const pitches = chooseNotes({ isLeft: name === 'left', struck: [...new Set(struck.map(m => m.midi))], tune, held, others, reach: limits.reach, notes });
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
    const short = shortBars(score.bars);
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
            const replaced = { starts: new Map(known.flatMap(k => k.ties).map(([start, stop]) => [stop, start])), gone: new Set<Element>() };
            for (const [bar, state] of states.entries()) if (thinBar(player, bar, state, !!short.get(bar)?.begins, limits, rhythm, replaced)) changed.add(bar);
            tidy();
        }
        const ties = { right: new Map(), left: new Map() };
        if (reach !== null || notes !== null) for (const [bar, state] of states.entries()) if (fitBar(player, bar, state, limits, ties)) changed.add(bar);
        tidy();
    }
    if (mark) score.bars[0][0].prepend(wordsFor(score.parts[0], mark));
    return { xml: writeScore(score.doc), tempo, changed: changed.size, bars: score.bars[0].length };
}
