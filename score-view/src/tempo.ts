/** The tempo for scores that have none of their own. */
import { barLength, hasTie, isRest, QUARTER, readBar } from './bar';
import { readTime, stateAtStart } from './signs';
import { startTempo } from './speed';
import { all, textOf } from './xml';

/**
 * The speed for a score that has none of its own, or null if it has. "bars" are
 * those of each part. "mark" is what was printed on the page, for scans.
 */
export function suggestTempo(bars: Element[][], mark = ''): number | null {
    const first = bars.map(measures => measures[0]);
    const has = (name: string, test: (el: Element) => boolean) => first.some(m => all(m, name).some(test));
    if (has('sound', el => Number(el.getAttribute('tempo')) > 0) || has('metronome', el => Number.parseFloat(textOf(el, 'per-minute')) > 0)) return null;
    const words = first.flatMap(m => all(m, 'words')).map(el => el.textContent);
    // Such as "ca. 76", which alphaTab does not understand.
    const numbers = first.flatMap(m => all(m, 'per-minute')).map(el => `= ${el.textContent}`);
    return startTempo(mark || [...words, ...numbers].join(' '), readTime(stateAtStart(bars[0][0])), busyness(bars));
}

/** How many notes begin during a quarter note, in the busier bars. Notes at the same time count once. */
function busyness(bars: Element[][]): number {
    const each = bars[0].map((_, i) => {
        const read = bars.map(measures => readBar(measures[i]));
        const events = read.flatMap(bar => bar.voices.flatMap(v => v.events));
        const starts = new Set(events.filter(e => !e.isGrace && e.notes.some(n => !isRest(n) && !hasTie(n, 'stop'))).map(e => e.start));
        const length = Math.max(...read.map(barLength)) / QUARTER;
        return length > 0 ? starts.size / length : 0;
    });
    return each.sort((a, b) => a - b)[Math.floor(0.8 * (each.length - 1))];
}
