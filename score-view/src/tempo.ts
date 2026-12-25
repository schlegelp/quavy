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
    const find = (name: string) => first.flatMap(m => all(m, name));
    const sounds = find('sound').filter(el => Number(el.getAttribute('tempo')) > 0);
    const metronomes = find('metronome');
    if (sounds.some(el => el.parentElement!.tagName === 'direction') || metronomes.some(el => Number.parseFloat(textOf(el, 'per-minute')) > 0)) return null;
    // alphaTab only follows a tempo inside a direction, and does not understand "ca. 76".
    if (sounds.length) return Number(sounds[0].getAttribute('tempo'));
    for (const el of metronomes) {
        const number = Number(/\d{2,3}/.exec(textOf(el, 'per-minute'))?.[0]);
        const quarters = { whole: 4, half: 2, quarter: 1, eighth: 0.5 }[textOf(el, 'beat-unit')];
        if (number && quarters) return Math.round(number * quarters * (2 - 0.5 ** all(el, 'beat-unit-dot').length));
    }
    const words = find('words').map(el => el.textContent).join(' ');
    return startTempo(mark || words, readTime(stateAtStart(bars[0][0])), busyness(bars));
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
