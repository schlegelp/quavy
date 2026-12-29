/**
 * Clefs that change within a bar. alphaTab knows only one clef per bar: it
 * leaves out the others, and also goes on with the old clef after that bar.
 * This part finds them in the score, clef-drawing.ts draws them.
 */
import type * as alphaTab from '@coderline/alphatab';
import { QUARTER } from './bar';
import { sendChanges } from './send-changes';
import { tracksOf } from './score';
import { clefsIn, clefStaff } from './signs';
import { children, textOf } from './xml';

/** A clef as alphaTab describes it in a bar. */
export type DrawnClef = Pick<alphaTab.model.Bar, 'clef' | 'clefOttava'>;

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
    return { clef: number, clefOttava: ottavas[textOf(clef, 'clef-octave-change')] ?? 2 };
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
    for (const { track, part } of tracksOf(new DOMParser().parseFromString(xml, 'application/xml').documentElement)) {
        /** By staff, the clef that alphaTab doesn't know about. */
        const inForce = new Map<number, DrawnClef>();
        for (const [bar, measure] of children(part, 'measure').entries()) {
            const drawn = (staff: number) => score.tracks[track]?.staves[staff]?.bars[bar];
            const found = clefsIn(measure).map(({ at, clef }) => ({ at, staff: clefStaff(clef) - 1, clef: drawnClef(clef) }));
            for (const { at, staff, clef } of found) if (at === 0) inForce.set(staff, clef);
            for (const [staff, clef] of inForce) Object.assign(drawn(staff) ?? {}, clef);
            for (const { at, staff, clef } of found) {
                if (at === 0) continue;
                const before = inForce.get(staff) ?? drawn(staff);
                inForce.set(staff, clef);
                if (before && (before.clef !== clef.clef || before.clefOttava !== clef.clefOttava)) changes.push({ track, staff, bar, at: (at * TICKS) / QUARTER, ...clef });
            }
        }
    }
    sendChanges(score, changes);
}
