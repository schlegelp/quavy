/** Checks whether the notes of a bar add up, and fits rests to them. */
import { type Bar, firstStaff, isBarRest, lengthOf, put, QUARTER, staffOf, type Voice } from './bar';

/** Uneven groups of notes can be off by a little through rounding. This is shorter than any note we know. */
export const SLACK = QUARTER / 32;

interface PartBar {
    bar: Bar;
    staves: number;
}

/** "alone" is what to call the only staff of a score. */
export const handName = (i: number, count: number, alone: string) =>
    count === 1 ? alone : count === 2 ? ['Right hand', 'Left hand'][i] : `Staff ${i + 1}`;

const handsOf = (parts: PartBar[]) =>
    parts.flatMap(({ bar, staves }, part) => Array.from({ length: staves }, (_, i) => ({ part, ...cover(bar.voices, i + 1) })));

/** True if all hands stop together before the end of the bar, as in an upbeat. */
export function isEvenlyShort(parts: PartBar[], expected: number): boolean {
    const hands = handsOf(parts).filter(h => h.end > 0);
    if (!hands.length) return false;
    const { end } = hands[0];
    return end < expected - SLACK && hands.every(h => Math.abs(h.end - end) <= SLACK && h.end - h.total <= SLACK);
}

/** Whether this voice does nothing but rest for the whole bar. */
const restsAll = ({ events }: Voice) => events.length === 1 && events[0].notes.some(isBarRest);

/** When the last voice stops that does more than rest for the whole bar, or 0. */
export const playedLength = (parts: Bar[]) => lengthOf(parts.flatMap(bar => bar.voices.filter(v => !restsAll(v)).flatMap(v => v.events)).filter(e => e.notes.length));

/**
 * Shortens rests that fill an upbeat, or half of a bar divided by a repeat sign, to what the others play there.
 * Expects the same bar of all parts. "halves" are the lengths of other bars that may complete this one. Without the
 * right one, a note may be missing, and the rests have to show that. Returns the parts that changed.
 */
export function fitBarRests(parts: Bar[], expected: number, halves: number[]): Bar[] {
    const played = playedLength(parts);
    if (!played || !halves.some(half => half > SLACK && Math.abs(half + played - expected) <= SLACK)) return [];
    return parts.filter(bar => {
        const tooLong = bar.voices.filter(v => restsAll(v) && v.events[0].length > played + SLACK);
        for (const { events } of tooLong) {
            events[0].length = played;
            put(events[0].notes[0], 'duration', String(played));
        }
        return tooLong.length > 0;
    });
}

/** Describes what is wrong with a bar, or returns "". */
export function findProblem(parts: PartBar[], expected: number, beat: number, mayBeShort: boolean): string {
    const hands = handsOf(parts);
    const describe = (i: number, length: number) =>
        `${handName(i, hands.length, 'This bar')}: ${inBeats(length / beat)} beats instead of ${inBeats(expected / beat)}`;
    const long = hands.findIndex(h => h.end > expected + SLACK);
    if (long >= 0) return describe(long, hands[long].end);
    // Notes can wander between the hands. Then there are gaps, but together the hands fill the bar.
    const wanders = parts.map(({ bar }, part) => {
        const own = hands.filter(h => h.part === part);
        const gaps = own.filter(h => h.total < expected - SLACK).length;
        return (gaps > 1 || crossesStaves(bar)) && merge(own.flatMap(h => h.spans)).total >= expected - SLACK;
    });
    const short = hands.map((_, i) => i).filter(i => hands[i].total < expected - SLACK && !wanders[hands[i].part]);
    if (!short.length) return '';
    if (mayBeShort && isEvenlyShort(parts, expected)) return '';
    const worst = short.reduce((a, b) => (hands[b].total < hands[a].total ? b : a));
    return describe(worst, hands[worst].total);
}

const crossesStaves = (bar: Bar) => bar.voices.some(v => new Set(v.events.flatMap(e => e.notes).map(staffOf)).size > 1);

type Span = [from: number, to: number];

function merge(spans: Span[]) {
    const joined: Span[] = [];
    for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
        const last = joined.at(-1);
        if (last && from <= last[1] + SLACK) last[1] = Math.max(last[1], to);
        else joined.push([from, to]);
    }
    const total = joined.reduce((sum, [from, to]) => sum + to - from, 0);
    return { spans: joined, total, end: joined.at(-1)?.[1] ?? 0 };
}

/** Which parts of a bar are filled on this staff, counting notes that its voices play on the other staff. */
function cover(voices: Voice[], staff: number) {
    const spans: Span[] = [];
    for (const voice of voices) {
        const isMain = firstStaff(voice) === staff;
        for (const e of voice.events) if (e.length && e.notes.length && (isMain || staffOf(e.notes[0]) === staff)) spans.push([e.start, e.start + e.length]);
    }
    return merge(spans);
}

/** Whether a gap can be the reason why a bar doesn't add up: its voice goes on for too long, or nothing else sounds on its staff. */
export function isSuspicious(bar: Bar, voice: Voice, gap: { start: number; length: number }, staff: number, expected: number): boolean {
    if (lengthOf(voice.events) > expected + SLACK) return true;
    const { spans } = cover(bar.voices.filter(v => v !== voice), staff);
    return !spans.some(([from, to]) => from <= gap.start + SLACK && to >= gap.start + gap.length - SLACK);
}

function inBeats(beats: number): string {
    const whole = Math.floor(beats + 0.01);
    const rest = ['', '¼', '½', '¾'][Math.round((beats - whole) * 4)];
    if (rest === undefined || Math.abs((beats - whole) * 4 - Math.round((beats - whole) * 4)) > 0.05) return beats.toFixed(1);
    return whole ? `${whole}${rest}` : rest || '0';
}
