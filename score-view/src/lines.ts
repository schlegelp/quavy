/** Lines that connect two notes: ties, slurs and slides. */
import { curves, hasTie, lengthOf, midiOf, readBar, removeTie } from './bar';
import { SLACK } from './check';
import { all, children, textOf } from './xml';

type Ends = [Element, Element];

/** Both ends of each slur and slide. If one of them goes, the other would find a partner far away. */
export function linesIn(measures: Element[]): Ends[] {
    const open = new Map<string, Element>();
    const found: Ends[] = [];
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

/** A note with a tie, and its place. */
interface Tied {
    note: Element;
    voice: string;
    bar: number;
    /** When it ends, or for the second note, when it starts. */
    at: number;
    /** Whether the tie can go over the bar line. In a scan, not all voices of a bar are equally long. */
    isLast: boolean;
}

/** The two notes of each tie. */
export function tiesIn(measures: Element[]): Ends[] {
    const starts = new Map<number, Tied[]>();
    const stops: (Tied & { pitch: number })[] = [];
    for (const [bar, measure] of measures.entries()) {
        for (const { name: voice, events } of readBar(measure).voices) {
            const end = lengthOf(events);
            for (const event of events) {
                const at = event.start + event.length;
                for (const note of event.notes) {
                    const pitch = midiOf(note)!;
                    if (hasTie(note, 'stop')) stops.push({ note, voice, bar, at: event.start, isLast: false, pitch });
                    if (hasTie(note, 'start')) starts.set(pitch, [...(starts.get(pitch) ?? []), { note, voice, bar, at, isLast: at === end }]);
                }
            }
        }
    }
    // Usually in the same voice, but it can also go to another one, or to the other staff.
    const found = new Map<Element, Element>();
    for (const isSameVoice of [true, false]) {
        for (const stop of stops) {
            if (found.has(stop.note)) continue;
            const open = starts.get(stop.pitch) ?? [];
            const isBefore = (start: Tied) => (start.bar === stop.bar ? Math.abs(start.at - stop.at) <= SLACK : start.bar === stop.bar - 1 && start.isLast && stop.at <= SLACK);
            const at = open.findIndex(start => isBefore(start) && (!isSameVoice || start.voice === stop.voice));
            if (at >= 0) found.set(stop.note, open.splice(at, 1)[0].note);
        }
    }
    return [...found].map(([stop, start]) => [start, stop]);
}

const notesIn = (measures: Element[]) => new Set(measures.flatMap(m => children(m, 'note')));

/** Removes what is left of ties that have lost one of their notes. "ties" is from before the notes changed. */
export function tidyTies(measures: Element[], ties: Ends[]) {
    const kept = notesIn(measures);
    for (const [start, stop] of ties) {
        if (kept.has(start) && kept.has(stop) && midiOf(start) !== null && midiOf(start) === midiOf(stop)) continue;
        removeTie(start, 'start');
        removeTie(stop, 'stop');
    }
}

/** The same for slurs and slides, from linesIn(). */
export function tidyCurves(measures: Element[], lines: Ends[]) {
    const kept = notesIn(measures);
    const isThere = (line: Element) => {
        const note = line.closest('note');
        return !!note && kept.has(note);
    };
    for (const ends of lines) if (!ends.every(isThere)) for (const line of ends) line.remove();
}
