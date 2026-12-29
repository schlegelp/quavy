/**
 * Makes a piano piece easier: chords that a hand can reach, with fewer notes, and an
 * accompaniment with fewer of them. The melody and the bass stay. Everything else in the
 * file is left alone.
 */
import { keepNotes, linesIn, wordsFor } from './arrange';
import { alterOf, type Bar, barLength, beamAgain, closestLength, type Event, firstStaff, handOver, hasTie, isRest, lineOf, midiOf, put, QUARTER, readBar, removeNotation, setLength, setPitch, silence, staffOf, type Voice, writeBar } from './bar';
import type { Eased, Easing } from './messages';
import { parseScore, type Score, writeScore } from './score';
import { barLengthIn, beamBeatIn, fifthsIn, readTime, type State, statesIn } from './signs';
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

const sounding = (event: Event) => event.notes.filter(n => !isRest(n));
const isIn = ({ staff }: Staff, note: Element) => staff === null || staffOf(note) === staff;

/** Next to a singer, only the piano gets easier. In some files and scans, each hand has a part of its own. */
function findPlayers({ parts, bars }: Score): Player[] {
    const played = parts.flatMap((part, p) => (all(part, 'pitch').length ? [bars[p]] : []));
    const stavesIn = (measures: Element[]) => Math.max(1, ...measures.flatMap(m => children(m, 'note')).map(staffOf));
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
    let left = notes - kept.length;
    const keep = (from: number, to: number) => {
        result.set(from, to);
        // Both voices of a hand can have the same note.
        if (kept.includes(to)) return;
        kept.push(to);
        left--;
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
                const value = (isOuter ? 10 : 0) + (first?.includes(from) ? 1 : 0) + (isNew ? 4 : 0) + (others.some(p => classOf(p) === classOf(to)) ? 0 : 2) + (isFar ? 0 : 1) + (worth[classOf(to - bass + 120)] ?? 0);
                return [{ from, to, value }];
            })
            .sort((a, b) => b.value - a.value);
    while (left > 0) {
        const [best] = options();
        if (!best) break;
        keep(best.from, best.to);
    }
    return result;
}

// ------------------------------------------------------------ Fewer notes in time

/** Where the hand may play again: on each beat, or only on the main ones. From the start of the bar to its end. */
function windowsOf(state: State, length: number, isFirst: boolean, rhythm: 'beat' | 'main'): number[] {
    const { beats, beatType } = readTime(state);
    // Two beats in 6/8.
    const inBeat = beatType >= 8 && beats % 3 === 0 ? 3 : 1;
    const beat = ((QUARTER * 4) / beatType) * inBeat;
    const count = beats / inBeat;
    const size = rhythm === 'beat' ? beat : count >= 4 && count % 2 === 0 ? (count / 2) * beat : count * beat;
    // An upbeat belongs to the end of a bar.
    const missing = isFirst ? Math.max(0, (barLengthIn(state) ?? length) - length) : 0;
    const starts = [0];
    for (let at = size - (missing % size); at < length; at += size) if (at > 0) starts.push(at);
    return [...starts, length];
}

const canBeWritten = (time: number) => time % (QUARTER / 8) === 0;

/** Gives a voice of the accompaniment one chord in each window that had more. Returns whether anything changed. */
function thinVoice(voice: Voice, windows: number[], isLeft: boolean, reach: number, notes: number, hasMelody: (from: number, to: number) => boolean): boolean {
    const timed = voice.events.filter(e => !e.isGrace);
    const isAttack = (e: Event) => sounding(e).some(n => !hasTie(n, 'stop'));
    const attacksIn = (from: number, to: number) => timed.filter(e => e.start >= from && e.start < to && isAttack(e));
    const [model] = timed.flatMap(sounding);
    const result: Event[] = [];
    let hasChanged = false;
    for (let first = 0; first < windows.length - 1; ) {
        // Windows with a note across the border between them go together.
        let last = first + 1;
        while (last < windows.length - 1 && timed.some(e => e.start < windows[last] && e.start + e.length > windows[last])) last++;
        const [from, to] = [windows[first], windows[last]];
        const borders = windows.slice(first, last + 1);
        first = last;
        const isBusy = borders.slice(1).some((end, i) => attacksIn(borders[i], end).length > 1);
        if (!isBusy || !hasMelody(from, to)) {
            // Grace notes at the end belong to the next bar line.
            result.push(...voice.events.filter(e => (e.start >= from && e.start < to) || (e.start === to && to === windows.at(-1))));
            continue;
        }
        hasChanged = true;
        for (const [i, end] of borders.slice(1).entries()) {
            const start = borders[i];
            const attacks = attacksIn(start, end);
            const sources = attacks.length ? attacks : timed.filter(e => sounding(e).length && e.start < end && e.start + e.length > start);
            if (!sources.length) {
                result.push(...silence(start, end, model));
                continue;
            }
            const begin = attacks.length && canBeWritten(attacks[0].start - start) && !timed.some(e => sounding(e).length && e.start < start && e.start + e.length > start) ? attacks[0].start : start;
            const byPitch = new Map(sources.flatMap(sounding).map(n => [midiOf(n)!, n]));
            const chosen = chooseNotes({ isLeft, struck: [...byPitch.keys()], held: [], others: [], reach: Math.min(reach, MERGED.reach), notes: Math.min(notes, MERGED.notes), first: sounding(sources[0]).map(n => midiOf(n)!) });
            const pitches = [...chosen].flatMap(([p, pitch]) => (pitch === null ? [] : [{ pitch, from: byPitch.get(p)!, octaves: (pitch - p) / 12 }])).sort((a, b) => b.pitch - a.pitch);
            const event: Event = { start: begin, length: 0, isGrace: false, notes: pitches.map(({ from, octaves }) => copyPitch(from, octaves)) };
            const until = Math.min(end, Math.max(...sources.map(e => e.start + e.length)));
            setLength(event, closestLength(until - begin));
            result.push(...silence(start, begin, model), event, ...silence(begin + event.length, end, model));
        }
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
    const mean = ({ voice }: HandVoice) => {
        const pitches = voice.events.flatMap(sounding).map(n => midiOf(n)!);
        return pitches.reduce((sum, p) => sum + p, 0) / pitches.length;
    };
    const highest = (some: HandVoice[]) => some.sort((a, b) => mean(b) - mean(a))[0]?.voice ?? null;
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

const readBars = ({ right, left }: Player, bar: number) => new Map([right, ...(left ? [left] : [])].map(s => [s.measures[bar], readBar(s.measures[bar])]));

function thinBar(player: Player, bar: number, state: State, { reach, notes }: Limits, rhythm: 'beat' | 'main'): boolean {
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
        if (!thinVoice(voice, windows, isLeft, reach, notes, hasMelody)) continue;
        finishNotes(voice, known, staff);
        beamAgain(voice, beamBeatIn(state));
        hasChanged = true;
    }
    if (hasChanged) for (const [measure, content] of contents) writeBar(measure, content);
    return hasChanged;
}

// ---------------------------------------------------------- Chords that fit the hand

interface Limits {
    reach: number;
    notes: number;
}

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
    const hands = (['left', 'right'] as const).flatMap(name => (player[name] ? [{ name, staff: player[name] }] : []));
    const contents = readBars(player, bar);
    const melody = findMelody(voicesOf(player, bar, contents));
    const chosen = new Map<Element, number | null>();
    /** The pitches of each hand that sound at a time, as chosen so far or as written. */
    const all = hands.map(({ name, staff }) => ({ name, moments: momentsOf(contents.get(staff.measures[bar])!.voices.flatMap(v => v.events), staff) }));
    for (const { name, moments } of all) {
        const own = ties[name];
        const other = all.find(h => h.name !== name)?.moments.flat() ?? [];
        for (const moment of moments) {
            const { start, isGrace } = moment[0].event;
            const goesOn = moment.filter(({ note, midi }) => hasTie(note, 'stop') && own.has(midi));
            for (const { note, midi } of goesOn) chosen.set(note, own.get(midi)!);
            const struck = moment.filter(m => !goesOn.includes(m));
            const isHeld = ({ event }: Played) => !event.isGrace && event.start < start && event.start + event.length > start;
            const held = isGrace ? [] : [...moments.flat().filter(isHeld), ...goesOn].flatMap(({ note }) => chosen.get(note) ?? []);
            const others = other.filter(m => !m.event.isGrace && m.event.start <= start && m.event.start + m.event.length > start).flatMap(({ note, midi }) => (chosen.has(note) ? (chosen.get(note) ?? []) : midi));
            const places = struck.length ? chooseNotes({ isLeft: name === 'left', struck: [...new Set(struck.map(m => m.midi))], tune: struck.find(m => melody?.events.includes(m.event) && m.event.notes.length === 1)?.midi, held, others, ...limits }) : null;
            for (const { note, midi } of struck) chosen.set(note, places!.get(midi)!);
            for (const { note, midi } of moment) {
                if (hasTie(note, 'start')) own.set(midi, chosen.get(note)!);
                else own.delete(midi);
            }
        }
    }

    const pitches: Parameters<typeof keepNotes>[1] = new Map();
    for (const [note, pitch] of chosen) if (pitch !== null) pitches.set(note, { pitch, original: { note, midi: midiOf(note)!, line: lineOf(note)!, alter: alterOf(note) } });
    const isChanged = (event: Event) => sounding(event).some(n => chosen.has(n) && chosen.get(n) !== midiOf(n));
    let hasChanged = false;
    for (const [measure, content] of contents) {
        let isTouched = false;
        for (const voice of content.voices) {
            const changed = voice.events.filter(isChanged);
            if (!changed.length) continue;
            isTouched = true;
            const gaps = changed.filter(event => keepNotes(event, pitches, fifthsIn(state), 0));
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
    const length = barLength({ voices, extras: [] });
    for (const voice of voices.filter(v => isSilent(v) && v.events.some(e => e.notes.length))) {
        const staff = firstStaff(voice);
        const isNeeded = !voices.some(v => !isSilent(v) && firstStaff(v) === staff && barLength({ voices: [v], extras: [] }) >= length);
        if (!isNeeded) voices.splice(voices.indexOf(voice), 1);
    }
}

// ----------------------------------------------------------------- Putting together

/** The two notes of each tie. */
function tiesIn(measures: Element[]): [Element, Element][] {
    const open = new Map<string, Element>();
    const found: [Element, Element][] = [];
    for (const note of measures.flatMap(m => children(m, 'note'))) {
        const name = `${textOf(note, 'staff')} ${midiOf(note)}`;
        const start = open.get(name);
        if (hasTie(note, 'stop') && start) {
            found.push([start, note]);
            open.delete(name);
        }
        if (hasTie(note, 'start')) open.set(name, note);
    }
    return found;
}

/** Removes ties, slurs and slides that have lost one of their ends. */
function tidyLines(measures: Element[], ties: [Element, Element][], lines: [Element, Element][]) {
    const kept = new Set(measures.flatMap(m => children(m, 'note')));
    const isThere = (el: Element) => kept.has(el) || measures.some(m => m.contains(el));
    for (const [start, stop] of ties) {
        const isWhole = kept.has(start) && kept.has(stop) && midiOf(start) !== null && midiOf(start) === midiOf(stop);
        if (isWhole) continue;
        for (const [note, type] of [[start, 'start'], [stop, 'stop']] as const) {
            for (const tie of children(note, 'tie')) if (tie.getAttribute('type') === type) tie.remove();
            removeNotation(note, 'tied', type);
        }
    }
    for (const ends of lines) if (!ends.every(isThere)) for (const el of ends) el.remove();
}

export function ease(source: string, { reach, notes, rhythm }: Easing, mark = ''): Eased {
    const score = parseScore(source);
    const players = findPlayers(score);
    if (!players.length) throw new Error('There are no notes in this piece.');
    const limits = { reach: reach ?? Infinity, notes: notes ?? Infinity };
    // With fewer notes, the guess would be another one.
    const tempo = suggestTempo(score.bars, mark);
    const changed = new Set<number>();
    for (const player of players) {
        const parts = [...new Set([player.right, ...(player.left ? [player.left] : [])].map(s => s.measures))];
        const states = statesIn(player.right.measures);
        const known = parts.map(measures => ({ measures, ties: tiesIn(measures), lines: linesIn(measures) }));
        const tidy = () => known.forEach(({ measures, ties, lines }) => tidyLines(measures, ties, lines));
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
