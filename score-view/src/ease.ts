/**
 * Makes a piano piece easier: chords that a hand can reach, with fewer notes, and an
 * accompaniment with fewer of them. The melody and the bass stay. The
 * whole piece can also move to a key with fewer sharps and flats. Everything else in the
 * file is left alone.
 */
import { alterOf, type Bar, barLength, beamAgain, canBeWritten, closestLength, type Event, firstStaff, handOver, hasTie, keepNotes, lengthOf, lineOf, meanPitch, midiOf, type Place, put, readBar, setLength, setPitch, silence, sounding, staffOf, stavesIn, type Voice, writeBar } from './bar';
import { SLACK } from './check';
import { easierKeys, findMode, keyAfter, moveScore } from './keys';
import { linesIn, tidyCurves, tidyTies, tiesIn } from './lines';
import type { Eased, Easing, Key } from './messages';
import { isStrummed, parseScore, type Score, shortBars, writeScore } from './score';
import { barLengthIn, beamBeatIn, beatsOf, clefIn, clefName, fifthsIn, isForDrums, readTime, type State, statesIn, wordsFor } from './signs';
import { suggestTempo } from './tempo';
import { all, child, children, make, textOf } from './xml';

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

/** Two parts are for one pianist if they have the same name, or none, or are named after the piano or its hands. */
function belongTogether({ doc, parts, bars }: Score, ...both: Element[][]): boolean {
    const names = both.map(measures => {
        const id = parts[bars.indexOf(measures)].getAttribute('id');
        const entry = all(doc.documentElement, 'score-part').find(p => p.getAttribute('id') === id);
        return entry ? textOf(entry, 'part-name').toLowerCase() : '';
    });
    return names[0] === names[1] || names.every(name => !name || /piano|klavier|clavier|hand|^[rl]\.? ?h/.test(name));
}

/** Next to a singer, only the piano gets easier. In some files and scans, each hand has a part of its own. */
function findPlayers(score: Score): Player[] {
    // Chords to strum are for another instrument.
    const parts = score.bars.slice(isStrummed(score.doc.documentElement) ? 1 : 0).filter(measures => measures.some(m => all(m, 'pitch').length) && !isForDrums(measures));
    const pianos = parts.filter(measures => stavesIn(measures) > 1);
    // A singer can be on a staff above.
    if (pianos.length) return pianos.map(measures => ({ right: { measures, staff: stavesIn(measures) - 1 }, left: { measures, staff: stavesIn(measures) } }));
    const [right, left] = parts.slice(-2);
    const isLow = !!left && clefName(clefIn(statesIn(left)[0], 1)) === 'bass';
    if ((parts.length === 2 || (parts.length === 3 && isLow)) && belongTogether(score, right, left)) return [{ right: { measures: right, staff: null }, left: { measures: left, staff: null } }];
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

// Triplets can be off by a tiny bit.
const isSameTime = (a: number, b: number) => Math.abs(a - b) <= SLACK;
const isAcross = (event: Event, time: number) => event.start < time - SLACK && event.start + event.length > time + SLACK;
const startsIn = (event: Event, from: number, to: number) => event.start >= from - SLACK && event.start < to - SLACK;

interface Limits {
    reach: number;
    notes: number;
}

/** The notes of one hand while they are thinned out. */
interface Thinning {
    isLeft: boolean;
    limits: Limits;
    /** Whether a note is tied to one that is still there. */
    goesOn(note: Element): boolean;
    hasMelody(from: number, to: number): boolean;
}

/** One chord for all that is played from one time to another, with rests around it. "first" is when the hand plays for the first time then. */
function mergeEvents(events: Event[], from: number, to: number, first: number, { isLeft, limits, goesOn }: Thinning): Event[] {
    const isAttack = (e: Event) => sounding(e).some(n => !goesOn(n));
    const attacks = events.filter(e => startsIn(e, from, to) && isAttack(e)).sort((a, b) => a.start - b.start);
    const held = events.filter(e => sounding(e).length && (isAcross(e, from) || (isSameTime(e.start, from) && !isAttack(e))));
    const [model] = events.flatMap(sounding);
    const around = (chord: Event) => {
        setLength(chord, closestLength(Math.min(to, lengthOf(attacks.length ? attacks : held)) - chord.start));
        return [...silence(from, chord.start, model), chord, ...silence(chord.start + chord.length, to, model)];
    };
    if (!attacks.length) {
        if (!held.length) return silence(from, to, model);
        // Notes from the bar before go on. They stay the same ones, because of their ties.
        const notes = held.flatMap(sounding);
        for (const [i, note] of notes.entries()) {
            for (const el of children(note, 'chord')) el.remove();
            if (i) put(note, 'chord', '');
        }
        return around({ start: from, length: held[0].length, isGrace: false, notes });
    }
    const byPitch = new Map(attacks.flatMap(sounding).map(n => [midiOf(n)!, n]));
    const chosen = chooseNotes({
        isLeft,
        struck: [...byPitch.keys()],
        held: [],
        others: [],
        reach: Math.min(limits.reach, MERGED.reach),
        notes: Math.min(limits.notes, MERGED.notes),
        first: attacks.filter(e => isSameTime(e.start, attacks[0].start)).flatMap(sounding).map(n => midiOf(n)!)
    });
    const places = [...chosen].flatMap(([p, pitch]) => (pitch === null ? [] : [{ note: byPitch.get(p)!, pitch, octaves: (pitch - p) / 12 }])).sort((a, b) => b.pitch - a.pitch);
    const start = !held.length && canBeWritten(first - from) ? first : from;
    return around({ start, length: 0, isGrace: false, notes: places.map(({ note, octaves }) => copyPitch(note, octaves)) });
}

/** What a voice has from one time to another. Rests are cut at both ends. */
function eventsIn(voice: Voice, from: number, to: number, isLast: boolean): Event[] {
    return voice.events.flatMap(e => {
        // With the grace notes at the end of the bar.
        if (sounding(e).length || e.isGrace) return startsIn(e, from, to) || (isLast && isSameTime(e.start, to)) ? [e] : [];
        const [start, end] = [Math.max(e.start, from), Math.min(e.start + e.length, to)];
        if (end - start <= SLACK) return [];
        if (start === e.start && end === e.start + e.length) return [e];
        return e.notes.length ? silence(start, end, e.notes[0]) : [{ ...e, start, length: end - start }];
    });
}

/** Gives the accompaniment of a hand one chord in each window that had more. The chords go to the first voice that has them. Returns whether anything changed. */
function thinVoices(all: Voice[], windows: number[], thinning: Thinning): boolean {
    const { goesOn, hasMelody } = thinning;
    const isAttack = (e: Event) => sounding(e).some(n => !goesOn(n));
    const borders = windows.slice(1, -1);
    const strikesOf = (voices: Voice[], from: number, to: number) =>
        voices
            .flatMap(v => v.events)
            .filter(e => !e.isGrace && startsIn(e, from, to) && isAttack(e))
            .map(e => e.start)
            .sort((a, b) => a - b)
            .filter((time, i, times) => !i || !isSameTime(time, times[i - 1]));
    // A voice with long notes, such as the bass below a broken chord, is easy already.
    const isHolding = (voice: Voice) => voice.events.some(e => !e.isGrace && sounding(e).length && borders.some(b => isAcross(e, b))) && windows.slice(1).every((to, i) => strikesOf([voice], windows[i], to).length < 2);
    const voices = all.filter(v => !isHolding(v));
    const timed = voices.flatMap(v => v.events).filter(e => !e.isGrace);
    const end = windows.at(-1)!;
    const results = voices.map((): Event[] => []);
    let hasChanged = false;
    /** Windows with a note across the border between them go together. */
    let group: { from: number; to: number; strikes: number[]; isBusy: boolean }[] = [];
    for (const [i, to] of windows.slice(1).entries()) {
        const strikes = strikesOf(all, windows[i], to);
        group.push({ from: windows[i], to, strikes, isBusy: strikes.length > 1 && strikesOf(voices, windows[i], to).length > 0 });
        if (to < end && timed.some(e => sounding(e).length && (isAcross(e, to) || (isSameTime(e.start, to) && sounding(e).some(goesOn))))) continue;
        const { from } = group[0];
        const busy = group.filter(w => w.isBusy);
        if (busy.length && busy.every(w => hasMelody(w.from, w.to))) {
            hasChanged = true;
            // While nothing new is played, the chord before goes on.
            const parts: typeof group = [];
            for (const window of group) {
                if (!parts.length || strikesOf(voices, window.from, window.to).length) parts.push({ ...window });
                else parts.at(-1)!.to = window.to;
            }
            for (const part of parts) results[0].push(...mergeEvents(timed, part.from, part.to, part.strikes[0] ?? part.from, thinning));
            for (const other of results.slice(1)) other.push({ start: from, length: to - from, notes: [], isGrace: false });
        } else for (const [v, voice] of voices.entries()) results[v].push(...eventsIn(voice, from, to, to === end));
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
function findMelody(voices: HandVoice[], state: State): Voice | null {
    const { beat } = beatsOf(readTime(state));
    const highest = (some: HandVoice[]) => some.sort((a, b) => meanPitch(b.voice) - meanPitch(a.voice))[0]?.voice ?? null;
    const right = voices.filter(v => !v.isLeft);
    // Chords after the beat, or the same one again and again, accompany a tune in the left hand of single notes on the beat.
    const isAfterBeat = ({ voice: { events } }: HandVoice) => {
        const chords = events.filter(e => sounding(e).length);
        const tops = new Set(chords.map(e => Math.max(...sounding(e).map(n => midiOf(n)!))));
        const isOnBeat = (e: Event) => isSameTime(e.start, Math.round(e.start / beat) * beat);
        return !sounding(events[0]).length && chords.every(e => sounding(e).length > 1) && (tops.size === 1 || !chords.some(isOnBeat));
    };
    const isTune = ({ voice: { events } }: HandVoice) => sounding(events[0]).length === 1 && events.every(e => sounding(e).length <= 1);
    // The tune can also dip below such chords in the same hand. A single held note is none.
    const isMoving = ({ voice: { events } }: HandVoice) => new Set(events.flatMap(sounding).map(midiOf)).size > 1;
    const below = right.some(isAfterBeat) && highest(right.filter(v => isTune(v) && isMoving(v) && !isAfterBeat(v)));
    return below || (right.length && right.every(isAfterBeat) && highest(voices.filter(v => v.isLeft && isTune(v)))) || highest(right);
}

/** What the two hands play in a bar. */
function voicesOf({ right, left }: Player, bar: number, contents: Map<Element, Bar>): HandVoice[] {
    return [...contents].flatMap(([measure, content]) =>
        content.voices.flatMap(voice => {
            const [note] = voice.events.flatMap(sounding);
            const isOn = (staff: Staff | null) => !!note && staff?.measures[bar] === measure && isIn(staff, note);
            // A singer can be on another staff of the same part.
            return isOn(right) || isOn(left) ? [{ voice, isLeft: isOn(left) }] : [];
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
    const melody = findMelody(voices, state);
    if (!melody) return false;
    const hasMelody = (from: number, to: number) => melody.events.some(e => sounding(e).length && e.start < to && (e.isGrace ? e.start >= from : e.start + e.length > from));
    const goesOn = (note: Element) => hasTie(note, 'stop') && !gone.has(starts.get(note)!);

    let hasChanged = false;
    // Between the beats, the melody goes on alone.
    for (const event of melody.events) {
        const played = sounding(event);
        if (event.isGrace || windows.some(w => isSameTime(w, event.start)) || played.length < 2) continue;
        const top = played.reduce((a, b) => (midiOf(b)! > midiOf(a)! ? b : a));
        if (top !== event.notes[0]) handOver(event.notes[0], top);
        for (const el of children(top, 'chord')) el.remove();
        for (const note of played) if (note !== top) gone.add(note);
        event.notes = [top];
        hasChanged = true;
    }
    for (const isLeft of [false, true]) {
        const own = voices.filter(v => v.isLeft === isLeft && v.voice !== melody).map(v => v.voice);
        if (!own.length) continue;
        const known = new Set(own.flatMap(v => v.events).flatMap(e => e.notes));
        const staff = textOf(own.flatMap(v => v.events).flatMap(sounding)[0], 'staff');
        if (!thinVoices(own, windows, { isLeft, limits, goesOn, hasMelody })) continue;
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
    const melody = findMelody(voicesOf(player, bar, contents), state);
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

/** The keys to choose from. All that is played on the piano has to stay on it, and the last bar with notes tells major from minor. */
function keysFor({ doc, bars }: Score, players: Player[]): Key[] {
    const staves = players.flatMap(stavesOf);
    const pitches = bars[0].map((_, bar) => staves.flatMap(s => children(s.measures[bar], 'note').flatMap(n => (isIn(s, n) ? (midiOf(n) ?? []) : []))));
    const { measures } = players[0].right;
    const fifths = statesIn(measures).map(fifthsIn);
    const last = pitches.findLastIndex(p => p.length);
    // In a piece that ends in another key, the end says nothing about the beginning.
    const mode = findMode(measures[0], fifths[last] === fifths[0] ? pitches[last] : [], fifths[0]);
    // Frets for a guitar next to the piano would have to be chosen anew.
    const isFretted = all(doc.documentElement, 'technical').some(t => child(t, 'fret'));
    return isFretted ? [keyAfter(fifths[0], 0, mode)] : easierKeys(fifths, pitches.flat(), mode);
}

export function ease(source: string, { reach, notes, rhythm, semitones }: Easing, mark = ''): Eased {
    const score = parseScore(source);
    const players = findPlayers(score);
    if (!players.length) throw new Error('There are no notes in this piece.');
    const limits = { reach: reach ?? Infinity, notes: notes ?? Infinity };
    // With fewer notes, the guess would be another one.
    const tempo = suggestTempo(score.bars, mark);
    const keys = keysFor(score, players);
    // First, so that the rest fits the pitches that will be played.
    moveScore(score.bars, semitones, keys.at(-1)!.fifths);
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
    return { xml: writeScore(score.doc), tempo, keys, changed: changed.size, bars: score.bars[0].length };
}
