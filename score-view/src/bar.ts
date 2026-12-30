/**
 * One bar as voices with events, instead of MusicXML's running position with
 * "backup" and "forward". Reading and writing keeps every element of a note
 * that we don't know about.
 */
import { all, child, children, make, textOf } from './xml';

/** Units per quarter note while correcting. Divides evenly for 64th notes and for groups of 3, 5 and 7. */
export const QUARTER = 3360;

export interface Event {
    start: number;
    length: number;
    /** The notes of a chord, or one rest. Empty for a gap, which other voices fill. */
    notes: Element[];
    isGrace: boolean;
}

export interface Voice {
    name: string;
    events: Event[];
}

/** Anything between the notes: clefs, dynamics, bar lines and so on. */
export interface Extra {
    at: number;
    node: Node;
}

export interface Bar {
    voices: Voice[];
    extras: Extra[];
}

export const staffOf = (el: Element) => Number(textOf(el, 'staff')) || 1;
/** How many staves these bars of a part use. */
export const stavesIn = (measures: Element[]) => Math.max(1, ...measures.flatMap(m => children(m, 'note')).map(staffOf));
/** The staff on which a voice begins. */
export const firstStaff = (voice: Voice) => staffOf(voice.events.find(e => e.notes.length)!.notes[0]);
export const isRest = (note: Element) => !child(note, 'pitch');
/** A rest that fills its bar, however long that is. */
export const isBarRest = (note: Element) => child(note, 'rest')?.getAttribute('measure') === 'yes';
/** The notes of an event, without rests. */
export const sounding = (event: Event) => event.notes.filter(n => !isRest(n));
/** When the last of these events ends. */
export const lengthOf = (events: Event[]) => events.reduce((end, e) => Math.max(end, e.start + e.length), 0);
export const barLength = (bar: Bar) => lengthOf(bar.voices.flatMap(v => v.events));

const durationOf = (el: Element) => Math.round(Number(textOf(el, 'duration'))) || 0;

export function readBar(measure: Element): Bar {
    const bar: Bar = { voices: [], extras: [] };
    let now = 0;
    let last: Event | null = null;
    for (const node of [...measure.childNodes]) {
        const el = node.nodeType === 1 ? (node as Element) : null;
        if (el?.tagName === 'backup') now = Math.max(0, now - durationOf(el));
        else if (el?.tagName === 'forward') now += durationOf(el);
        else if (el?.tagName === 'note') {
            if (child(el, 'chord') && last) {
                last.notes.push(el);
                continue;
            }
            const isGrace = !!child(el, 'grace');
            last = { start: now, length: isGrace ? 0 : durationOf(el), notes: [el], isGrace };
            addTo(bar, textOf(el, 'voice') || '1', last);
            now += last.length;
        } else if (el || node.nodeType === 8) bar.extras.push({ at: now, node });
    }
    return bar;
}

function addTo(bar: Bar, name: string, event: Event) {
    // Some programs use the same voice number twice at the same time. Keep those apart.
    let voice = bar.voices.find(v => v.name === name && lengthOf(v.events) <= event.start);
    if (!voice) bar.voices.push((voice = { name, events: [] }));
    const end = lengthOf(voice.events);
    if (end < event.start) voice.events.push({ start: end, length: event.start - end, notes: [], isGrace: false });
    voice.events.push(event);
}

/** Moves every event to directly after the one before. */
export function closeUp(voice: Voice) {
    let now = 0;
    for (const event of voice.events) {
        event.start = now;
        now += event.length;
    }
}

/** While a bar is corrected, it can be too short for a while. The name of a chord then remembers its time in this way. */
function delay(harmony: Element, by: number) {
    const old = child(harmony, 'offset');
    const offset = make(harmony, 'offset', String((Number(old?.textContent) || 0) + by));
    if (old) old.replaceWith(offset);
    else harmony.insertBefore(offset, child(harmony, 'staff'));
}

export function writeBar(measure: Element, bar: Bar) {
    const end = barLength(bar);
    let now = 0;
    const result: Node[] = [];
    const moveTo = (time: number) => {
        if (time === now) return;
        const move = make(measure, time < now ? 'backup' : 'forward');
        move.append(make(measure, 'duration', String(Math.abs(time - now))));
        result.push(move);
        now = time;
    };
    // Each sign goes into a voice on its own staff, or else into the first voice.
    const firstOn = new Map<number, Voice>();
    for (const voice of bar.voices) {
        for (const note of voice.events.flatMap(e => e.notes)) if (!firstOn.has(staffOf(note))) firstOn.set(staffOf(note), voice);
    }
    const waiting = new Map<Voice | undefined, Extra[]>();
    for (const extra of bar.extras) {
        const el = extra.node.nodeType === 1 ? (extra.node as Element) : null;
        const staff = el?.tagName === 'direction' && child(el, 'staff') ? firstOn.get(staffOf(el)) : undefined;
        const atEnd = el?.tagName === 'barline' && el.getAttribute('location') !== 'left' && extra.at > 0;
        if (el?.tagName === 'harmony' && extra.at > end) delay(el, extra.at - end);
        const voice = atEnd ? undefined : (staff ?? bar.voices[0]);
        waiting.set(voice, [...(waiting.get(voice) ?? []), { at: atEnd ? end : Math.min(extra.at, end), node: extra.node }]);
    }
    for (const voice of bar.voices) {
        const extras = (waiting.get(voice) ?? []).sort((a, b) => a.at - b.at);
        const place = (until: number) => {
            while (extras.length && extras[0].at <= until) {
                const extra = extras.shift()!;
                moveTo(extra.at);
                result.push(extra.node);
            }
        };
        for (const event of voice.events) {
            place(event.start);
            if (!event.notes.length) continue;
            moveTo(event.start);
            result.push(...event.notes);
            now += event.length;
        }
        place(end);
    }
    moveTo(Math.max(now, end));
    result.push(...(waiting.get(undefined) ?? []).map(e => e.node));
    measure.replaceChildren(...result);
}

// ------------------------------------------------------------ Parts of a note

// The order that the MusicXML standard asks for.
const noteOrder = [
    'grace', 'cue', 'chord', 'pitch', 'unpitched', 'rest', 'duration', 'tie', 'instrument', 'footnote', 'level', 'voice', 'type', 'dot',
    'accidental', 'time-modification', 'stem', 'notehead', 'notehead-text', 'staff', 'beam', 'notations', 'lyric', 'play'
];

/** Puts an element in its proper place in a note, after others of its kind. */
export function insert(note: Element, el: Element) {
    const rank = noteOrder.indexOf(el.tagName);
    const next = [...note.children].find(c => noteOrder.indexOf(c.tagName) > rank);
    note.insertBefore(el, next ?? null);
}

export const hasTie = (note: Element, type: 'start' | 'stop') => children(note, 'tie').some(t => t.getAttribute('type') === type);

export function remove(note: Element, ...names: string[]) {
    for (const el of [...note.children]) if (names.includes(el.tagName)) el.remove();
}

export function put(note: Element, name: string, text: string) {
    remove(note, name);
    insert(note, make(note, name, text));
}

export function removeNotation(note: Element, name: string, type?: string) {
    for (const notations of children(note, 'notations')) {
        for (const el of children(notations, name)) if (!type || el.getAttribute('type') === type) el.remove();
        if (!notations.children.length) notations.remove();
    }
}

export function removeTie(note: Element, type: 'start' | 'stop') {
    for (const tie of children(note, 'tie')) if (tie.getAttribute('type') === type) tie.remove();
    removeNotation(note, 'tied', type);
}

/** Beams, slurs, words and other signs belong to a chord. They are written on its first note, so another one takes them over. */
export function handOver(from: Element, to: Element) {
    for (const beam of children(from, 'beam')) insert(to, beam);
    if (!child(to, 'lyric')) for (const lyric of children(from, 'lyric')) insert(to, lyric);
    for (const el of children(from, 'notations').flatMap(n => [...n.children])) {
        if (el.tagName === 'tied' || el.tagName === 'technical') continue;
        let notations = child(to, 'notations');
        if (!notations) insert(to, (notations = make(to, 'notations')));
        notations.append(el);
    }
}

// -------------------------------------------------------------------- Pitches

export const steps = 'CDEFGAB';

/** Counts lines and spaces: 28 is C4 (middle C), 29 is D4. */
export function lineOf(note: Element): number | null {
    const pitch = child(note, 'pitch');
    return pitch && Number(textOf(pitch, 'octave')) * 7 + steps.indexOf(textOf(pitch, 'step'));
}

export function alterOf(note: Element): number {
    const pitch = child(note, 'pitch');
    return pitch ? Number(textOf(pitch, 'alter')) || 0 : 0;
}

export function setPitch(note: Element, line: number, alter: number) {
    const pitch = make(note, 'pitch');
    pitch.append(make(note, 'step', steps[line % 7]));
    if (alter) pitch.append(make(note, 'alter', String(alter)));
    pitch.append(make(note, 'octave', String(Math.floor(line / 7))));
    remove(note, 'pitch', 'rest', 'unpitched');
    insert(note, pitch);
}

/** The pitch of a line or space without any sign, in semitones. */
export const midiOfLine = (line: number) => Math.floor(line / 7) * 12 + 12 + [0, 2, 4, 5, 7, 9, 11][line % 7];

/** Counted in semitones; middle C is 60. */
export function midiOf(note: Element): number | null {
    const line = lineOf(note);
    return line === null ? null : midiOfLine(line) + alterOf(note);
}

/** What the key signature does to a line: 1 for sharp, -1 for flat. */
export function keyAlter(line: number, fifths: number): number {
    const order = 'FCGDAEB'.indexOf(steps[line % 7]);
    if (fifths > 0) return order < fifths ? 1 : 0;
    return 6 - order < -fifths ? -1 : 0;
}

export function meanPitch(voice: Voice): number {
    const notes = voice.events.flatMap(sounding).map(n => midiOf(n)!);
    return notes.reduce((sum, n) => sum + n, 0) / notes.length;
}

/** Lines from one note to another. */
export const curves = ['slur', 'slide', 'glissando'];

function setRest(note: Element) {
    for (const name of ['tied', ...curves, 'technical', 'articulations', 'ornaments', 'arpeggiate', 'fermata', 'dynamics']) removeNotation(note, name);
    remove(note, 'chord', 'pitch', 'tie', 'accidental', 'stem', 'notehead', 'beam', 'lyric');
    insert(note, make(note, 'rest'));
}

/** Where a note is written. */
export interface Place {
    line: number;
    alter: number;
}

/** Leaves the notes of an event that have a place, and moves them there. Returns whether it became a rest. */
export function keepNotes(event: Event, places: Map<Element, Place>): boolean {
    if (!sounding(event).length) return false;
    const [first] = event.notes;
    const pitchOf = (note: Element) => midiOfLine(places.get(note)!.line) + places.get(note)!.alter;
    const kept = event.notes.filter(n => places.has(n)).sort((a, b) => pitchOf(b) - pitchOf(a));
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
        const { line, alter } = places.get(note)!;
        setPitch(note, line, alter);
        remove(note, 'chord', 'accidental', 'stem', 'instrument');
        // Fingers, strings and frets for the original notes.
        for (const technical of all(note, 'technical')) technical.remove();
        if (i) insert(note, make(note, 'chord'));
    }
    event.notes = kept;
    return false;
}

// -------------------------------------------------------------------- Lengths

/** Whether rests and notes can be written from one of these times to another without triplets. */
export const canBeWritten = (...times: number[]) => times.every(t => t % (QUARTER / 8) === 0);

export const kinds = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th'] as const;
export type Kind = (typeof kinds)[number];

/** How many flags or beams a note has. */
export const flagsOf = (kind: Kind) => Math.max(0, kinds.indexOf(kind) - 2);
/** The code of a rest in the music font, where they follow each other. */
export const restSign = (kind: Kind) => 0xe4e3 + kinds.indexOf(kind);

export interface Length {
    kind: Kind;
    dots: number;
    isTriplet: boolean;
}

const plain = (kind: Kind, dots: number) => ((QUARTER * 4) / 2 ** kinds.indexOf(kind)) * (2 - 0.5 ** dots);

/** The written length that fits a duration best without being longer. */
export function closestLength(duration: number): Length {
    for (const kind of kinds) {
        for (const dots of [1, 0]) if (plain(kind, dots) <= duration) return { kind, dots, isTriplet: false };
    }
    return { kind: '64th', dots: 0, isTriplet: false };
}

/** The rest for a gap, which can also be part of a triplet. "isExact" tells whether it is as long as the gap. */
export function restLength(duration: number): Length & { isExact: boolean } {
    const isExact = (length: Length, units: number) => Math.abs(unitsOf(length) - units) <= 1;
    const [closest, triplet] = [closestLength(duration), closestLength(duration * 1.5)];
    if (!isExact(closest, duration) && !triplet.dots && isExact(triplet, duration * 1.5)) return { ...triplet, isTriplet: true, isExact: true };
    return { ...closest, isExact: isExact(closest, duration) };
}

export const unitsOf = ({ kind, dots }: Length) => Math.round(plain(kind, dots));

export function readLength(event: Event): Length {
    const note = event.notes[0];
    // A rest for a whole bar is often written as a whole rest, also in 3/4.
    const kind = isBarRest(note) ? undefined : kinds.find(k => k === textOf(note, 'type'));
    if (!kind) return closestLength(event.length);
    const change = child(note, 'time-modification');
    return {
        kind,
        dots: children(note, 'dot').length,
        isTriplet: !!change && textOf(change, 'actual-notes') === '3' && textOf(change, 'normal-notes') === '2'
    };
}

export function setLength(event: Event, { kind, dots, isTriplet }: Length) {
    const was = readLength(event);
    for (const note of event.notes) {
        remove(note, 'dot');
        put(note, 'type', kind);
        for (let i = 0; i < dots; i++) insert(note, make(note, 'dot'));
        child(note, 'rest')?.removeAttribute('measure');
        if (isTriplet !== was.isTriplet) {
            remove(note, 'time-modification');
            removeNotation(note, 'tuplet');
            if (isTriplet) {
                const change = make(note, 'time-modification');
                change.append(make(note, 'actual-notes', '3'), make(note, 'normal-notes', '2'));
                insert(note, change);
            }
        }
    }
    if (event.isGrace) return;
    const change = child(event.notes[0], 'time-modification');
    const ratio = change ? Number(textOf(change, 'normal-notes')) / Number(textOf(change, 'actual-notes')) || 1 : 1;
    event.length = Math.round(plain(kind, dots) * ratio);
    for (const note of event.notes) put(note, 'duration', String(event.length));
}

/** Rests from one time to another. */
export function silence(from: number, to: number, parent: Element): Event[] {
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

/** Joins short notes within each beat, as in most printed music. */
export function beamAgain(voice: Voice, beat: number) {
    const flags = (e: Event) => (e.isGrace || !e.notes.length || isRest(e.notes[0]) ? 0 : flagsOf(readLength(e).kind));
    const events = voice.events.filter(e => !e.isGrace);
    for (const note of events.flatMap(e => e.notes)) remove(note, 'beam');
    const groups: Event[][] = [];
    for (const [i, event] of events.entries()) {
        const before = events[i - 1];
        const joins = before && flags(event) && flags(before) && Math.floor(event.start / beat) === Math.floor(before.start / beat);
        if (joins) groups.at(-1)!.push(event);
        else groups.push([event]);
    }
    for (const group of groups.filter(g => g.length > 1)) {
        for (const [i, event] of group.entries()) {
            // Only the first note of a chord carries the beam.
            for (let level = 1; level <= flags(event); level++) {
                const left = i > 0 && flags(group[i - 1]) >= level;
                const right = i + 1 < group.length && flags(group[i + 1]) >= level;
                const hook = i > 0 ? 'backward hook' : 'forward hook';
                const beam = make(event.notes[0], 'beam', left && right ? 'continue' : left ? 'end' : right ? 'begin' : hook);
                beam.setAttribute('number', String(level));
                insert(event.notes[0], beam);
            }
        }
    }
}
