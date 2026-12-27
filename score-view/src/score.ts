/** Reads a MusicXML score into a form that is easier to work with. */
import { isBarRest, QUARTER, readBar, writeBar } from './bar';
import { fitBarRests, playedLength } from './check';
import { OLD_STRUMMING, STRUMMING } from './messages';
import { numberVerses } from './lyrics';
import { barLengthIn, repeatsOf, statesIn } from './signs';
import { all, children, make } from './xml';

export interface Score {
    doc: Document;
    parts: Element[];
    /** The bars of each part. All parts have the same number of bars, and QUARTER units per quarter note. */
    bars: Element[][];
}

export function parseScore(source: string): Score {
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    if (all(doc.documentElement, 'parsererror').length || doc.documentElement.tagName === 'parsererror') throw new Error('This file is not valid XML.');
    if (doc.documentElement.tagName !== 'score-partwise') throw new Error('This is not a MusicXML score (score-partwise).');
    const parts = children(doc.documentElement, 'part');
    const bars = parts.map(p => children(p, 'measure'));
    const count = Math.max(0, ...bars.map(b => b.length));
    if (!count) throw new Error('This score has no bars.');
    parts.forEach(numberVerses);
    for (const measures of bars) {
        unifyUnits(measures);
        // In a scan, a bar line can be missed in one part only.
        while (measures.length < count) measures.push(make(doc.documentElement, 'measure'));
    }
    fitAllBarRests(bars);
    return { doc, parts, bars };
}

/** See fitBarRests(). "open" gives a bar that may be changed. */
export function fitAllBarRests(bars: Element[][], open = (part: number, bar: number) => bars[part][bar]) {
    const short = new Map(bars[0].flatMap((_, bar) => (mayBeShort(bars, bar) ? [[bar, playedLength(bars.map(measures => readBar(measures[bar])))]] : [])));
    for (const [bar, state] of statesIn(bars[0]).entries()) {
        if (!bars.some(measures => children(measures[bar], 'note').some(isBarRest))) continue;
        const expected = barLengthIn(state);
        if (!expected) continue;
        // Copies, because undoing a correction needs the notes as they were.
        const parts = bars.map(measures => readBar(measures[bar].cloneNode(true) as Element));
        const halves = short.has(bar) ? [...short].filter(([other]) => other !== bar).map(([, length]) => length) : [];
        for (const content of fitBarRests(parts, expected, halves)) writeBar(open(parts.indexOf(content), bar), content);
    }
}

export const strummingField = (score: Element) => all(score, 'miscellaneous-field').find(f => [STRUMMING, OLD_STRUMMING].includes(f.getAttribute('name') ?? ''));
/** Whether the first part has chords to strum, and the second one the melody. */
export const isStrummed = (score: Element) => !!strummingField(score) && children(score, 'part').length === 2;

/** For keeping a score as a file. Browsers differ in whether they write the first line themselves. */
export const writeScore = (doc: Document) =>
    `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(doc).replace(/^\s*<\?xml[^>]*\?>\s*/, '')}`;

function unifyUnits(measures: Element[]) {
    let divisions = 1;
    if (measures.length && !measures.some(m => all(m, 'divisions').length)) {
        // Every file should have them. Without, a quarter note is one unit.
        const attributes = all(measures[0], 'attributes')[0] ?? make(measures[0], 'attributes');
        if (!attributes.parentElement) measures[0].prepend(attributes);
        attributes.prepend(make(attributes, 'divisions', '1'));
    }
    for (const el of measures.flatMap(m => [...m.getElementsByTagName('*')])) {
        if (el.tagName === 'divisions') {
            divisions = Number(el.textContent) || 1;
            el.textContent = String(QUARTER);
        } else if (el.tagName === 'duration' || el.tagName === 'offset') el.textContent = String(Math.round((Number(el.textContent) * QUARTER) / divisions));
    }
}

/** An upbeat, the last bar, or a bar divided by a repeat sign may be shorter than the others. */
export function mayBeShort(bars: Element[][], bar: number): boolean {
    const has = (b: number, direction: 'forward' | 'backward') => bars.some(m => m[b] && repeatsOf(m[b], direction).length);
    return bar === 0 || bar === bars[0].length - 1 || has(bar, 'backward') || has(bar, 'forward') || has(bar - 1, 'backward') || has(bar + 1, 'forward');
}
