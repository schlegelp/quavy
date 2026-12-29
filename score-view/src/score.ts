/** Reads a MusicXML score into a form that is easier to work with. */
import { type Bar, isBarRest, QUARTER, readBar, writeBar } from './bar';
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

/** For playing or arranging a score. For correcting it, "keepRests" leaves the rests as they are in the file. */
export function parseScore(source: string, keepRests = false): Score {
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
    if (!keepRests) fitAllBarRests(bars);
    return { doc, parts, bars };
}

function fitAllBarRests(bars: Element[][]) {
    const short = shortBars(bars);
    for (const [bar, state] of statesIn(bars[0]).entries()) {
        const expected = barLengthIn(state);
        if (!expected || !hasBarRest(bars, bar)) continue;
        const parts = bars.map(measures => readBar(measures[bar]));
        for (const content of fitBarRests(parts, expected, halvesFor(bar, short))) writeBar(bars[parts.indexOf(content)][bar], content);
    }
}

const hasBarRest = (bars: Element[][], bar: number) => bars.some(measures => children(measures[bar], 'note').some(isBarRest));

/** One bar of all parts, after fitBarRests(). The score itself stays as it is. */
export function readFitted(bars: Element[][], bar: number, expected: number | null, halves: number[]): Bar[] {
    if (!expected || !hasBarRest(bars, bar)) return bars.map(measures => readBar(measures[bar]));
    const parts = bars.map(measures => readBar(measures[bar].cloneNode(true) as Element));
    fitBarRests(parts, expected, halves);
    return parts;
}

/** The lengths of the bars that may complete this one: an end for a beginning, and the other way round. */
export function halvesFor(bar: number, short: ShortBars): number[] {
    const own = short.get(bar);
    if (!own) return [];
    return [...short].filter(([other, { begins, ends }]) => other !== bar && ((own.begins && ends) || (own.ends && begins))).map(([, { length }]) => length);
}

/** By number, the bars that may be shorter than the others: an upbeat, the last bar, or a bar divided by a repeat sign. */
export type ShortBars = Map<number, { begins: boolean; ends: boolean; length: number }>;

export function shortBars(bars: Element[][]): ShortBars {
    const short: ShortBars = new Map();
    for (let bar = 0; bar < bars[0].length; bar++) {
        const [begins, ends] = [mayBegin(bars, bar), mayEnd(bars, bar)];
        // A second ending comes after a repeat sign, but is an end too.
        const endsEnding = bars.some(m => all(m[bar], 'ending').some(e => e.getAttribute('type') !== 'start'));
        if (begins || ends) short.set(bar, { begins, ends: ends || endsEnding, length: playedLength(bars.map(measures => readBar(measures[bar]))) });
    }
    return short;
}

/** The parts of a score, with their numbers in alphaTab. It counts them as in the list at the start of the file, and leaves out others. */
export function tracksOf(score: Element): { track: number; part: Element }[] {
    const ids = all(score, 'score-part').map(p => p.getAttribute('id'));
    return children(score, 'part').flatMap(part => {
        const track = ids.indexOf(part.getAttribute('id'));
        return track < 0 ? [] : [{ track, part }];
    });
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

const hasRepeat = (bars: Element[][], bar: number, direction: 'forward' | 'backward') => bars.some(m => m[bar] && repeatsOf(m[bar], direction).length);
/** Whether music begins here, perhaps with an upbeat. */
const mayBegin = (bars: Element[][], bar: number) => bar === 0 || hasRepeat(bars, bar, 'forward') || hasRepeat(bars, bar - 1, 'backward');
/** Whether music ends here, perhaps before the bar is full. */
const mayEnd = (bars: Element[][], bar: number) => bar === bars[0].length - 1 || hasRepeat(bars, bar, 'backward') || hasRepeat(bars, bar + 1, 'forward');

/** An upbeat, the last bar, or a bar divided by a repeat sign may be shorter than the others. */
export const mayBeShort = (bars: Element[][], bar: number) => mayBegin(bars, bar) || mayEnd(bars, bar);
