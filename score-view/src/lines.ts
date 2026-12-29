/** Lines that connect two notes: ties, slurs and slides. */
import { barLength, curves, hasTie, midiOf, readBar, removeTie } from './bar';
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
    interface Open {
        note: Element;
        voice: string;
    }
    /** By the bar and the time where a tie ends, and the pitch. */
    const open = new Map<string, Open[]>();
    const stops: { note: Element; voice: string; key: string }[] = [];
    for (const [i, measure] of measures.entries()) {
        const bar = readBar(measure);
        const length = barLength(bar);
        for (const { name: voice, events } of bar.voices) {
            for (const event of events) {
                const end = event.start + event.length;
                for (const note of event.notes) {
                    const pitch = midiOf(note);
                    if (hasTie(note, 'stop')) stops.push({ note, voice, key: `${i} ${event.start} ${pitch}` });
                    if (!hasTie(note, 'start')) continue;
                    const key = end >= length ? `${i + 1} 0 ${pitch}` : `${i} ${end} ${pitch}`;
                    open.set(key, [...(open.get(key) ?? []), { note, voice }]);
                }
            }
        }
    }
    // Usually in the same voice, but it can also go to another one, or to the other staff.
    const found = new Map<Element, Element>();
    for (const isSameVoice of [true, false]) {
        for (const { note, voice, key } of stops) {
            const starts = open.get(key) ?? [];
            const at = found.has(note) ? -1 : starts.findIndex(s => !isSameVoice || s.voice === voice);
            if (at >= 0) found.set(note, starts.splice(at, 1)[0].note);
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
