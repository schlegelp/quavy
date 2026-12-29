/** Lines that connect two notes: ties, slurs and slides. */
import { curves, hasTie, midiOf, removeTie } from './bar';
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

/** The two notes of each tie. */
export function tiesIn(measures: Element[]): Ends[] {
    const open = new Map<string, Element>();
    const found: Ends[] = [];
    for (const note of measures.flatMap(m => children(m, 'note'))) {
        const [stops, starts] = [hasTie(note, 'stop'), hasTie(note, 'start')];
        if (!stops && !starts) continue;
        const name = `${textOf(note, 'staff')} ${midiOf(note)}`;
        const start = open.get(name);
        if (stops && start) {
            found.push([start, note]);
            open.delete(name);
        }
        if (starts) open.set(name, note);
    }
    return found;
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
