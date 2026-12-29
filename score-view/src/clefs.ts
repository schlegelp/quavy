/**
 * Clefs that change within a bar. alphaTab knows only one clef per bar: it
 * leaves out the others, and also goes on with the old clef after that bar.
 * This part finds them in the score, clef-drawing.ts draws them.
 */
import type * as alphaTab from '@coderline/alphatab';
import { QUARTER, readBar } from './bar';
import { clefStaff } from './signs';
import { children, textOf } from './xml';

/** A clef as alphaTab describes it, with its numbers for "Clef" and "Ottavia". */
export interface DrawnClef {
    clef: number;
    ottava: number;
}

export interface ClefChange extends DrawnClef {
    track: number;
    staff: number;
    bar: number;
    /** Time in the bar, in alphaTab's units. */
    at: number;
}

const TICKS = 960;
const ottavas: Record<string, number> = { '2': 0, '1': 1, '-1': 3, '-2': 4 };

function drawnClef(clef: Element): DrawnClef {
    const sign = textOf(clef, 'sign');
    const number = sign === 'F' ? 3 : sign === 'C' ? (textOf(clef, 'line') === '4' ? 2 : 1) : sign === 'percussion' ? 0 : 4;
    return { clef: number, ottava: ottavas[textOf(clef, 'clef-octave-change')] ?? 2 };
}

/** Most scores have none, so don't read those a second time. */
const mayHaveChanges = (xml: string) =>
    xml.split('</measure>').some(measure => {
        const note = measure.indexOf('<note');
        return note >= 0 && measure.lastIndexOf('<clef') > note;
    });

/** Corrects the clefs of a score that alphaTab has read from this MusicXML, with QUARTER units per quarter note. */
export function addClefChanges(score: alphaTab.model.Score, xml: string) {
    if (!mayHaveChanges(xml)) return;
    const changes: ClefChange[] = [];
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    for (const [track, part] of children(doc.documentElement, 'part').entries()) {
        /** By staff, the clef that alphaTab doesn't know about. */
        const inForce = new Map<number, DrawnClef>();
        for (const [bar, measure] of children(part, 'measure').entries()) {
            const found = readBar(measure)
                .extras.filter(e => e.node.nodeType === 1)
                .flatMap(({ at, node }) => children(node as Element, 'clef').map(el => ({ at, staff: clefStaff(el) - 1, ...drawnClef(el) })))
                .sort((a, b) => a.at - b.at);
            for (const { at, staff, clef, ottava } of found) if (at === 0) inForce.set(staff, { clef, ottava });
            for (const [staff, { clef, ottava }] of inForce) {
                const drawn = score.tracks[track]?.staves[staff]?.bars[bar];
                if (drawn) Object.assign(drawn, { clef, clefOttava: ottava });
            }
            for (const { at, staff, clef, ottava } of found) {
                if (at === 0) continue;
                const before = inForce.get(staff) ?? clefOf(score.tracks[track]?.staves[staff]?.bars[bar]);
                inForce.set(staff, { clef, ottava });
                if (before && (before.clef !== clef || before.ottava !== ottava)) changes.push({ track, staff, bar, at: (at * TICKS) / QUARTER, clef, ottava });
            }
        }
    }
    // The score is drawn in another thread. This text goes there with it, and alphaTab doesn't show it.
    score.notices = JSON.stringify(changes);
}

const clefOf = (bar?: alphaTab.model.Bar): DrawnClef | null => (bar ? { clef: bar.clef, ottava: bar.clefOttava } : null);
