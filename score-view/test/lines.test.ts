import { expect, it } from 'vitest';
import { hasTie } from '../src/bar';
import { tiesIn } from '../src/lines';
import { parseScore } from '../src/score';
import { textOf } from '../src/xml';
import { back, bar, piano, play } from './piano';

const [start, stop] = ['start', 'stop'].map(type => `<tie type="${type}"/>`);

it('finds the two ends of ties by their time and voice', () => {
    const inVoice = (voice: number, notes: string) => notes.replace(/<voice>\d<\/voice>/g, `<voice>${voice}</voice>`);
    const first = bar(play('E5', 8, 1), play('C3', 8, 2)) + back + inVoice(3, play('C4', 8, 1, start));
    // Another voice comes first in the file, with a tie of its own on the same note.
    const second = play('E5', 4, 1) + play('C4', 4, 1, start) + back + play('C3', 8, 2) + back + inVoice(3, play('C4', 4, 1, stop) + play('G4', 4, 1));
    const third = play('E5', 8, 1) + back + play('C4', 8, 2, stop);
    const ties = tiesIn(parseScore(piano([first, second, third])).bars[0]);
    expect(ties.map(ends => ends.map(n => textOf(n, 'voice')))).toEqual([['3', '3'], ['1', '2']]);
    expect(ties.every(([a, b]) => hasTie(a, 'start') && hasTie(b, 'stop'))).toBe(true);
});

it('finds ties over the bar line from a voice that ends too early', () => {
    const short = bar(play('E5', 8, 1), play('C3', 4, 2, start));
    const ties = tiesIn(parseScore(piano([short, bar(play('E5', 8, 1), play('C3', 8, 2, stop))])).bars[0]);
    expect(ties).toHaveLength(1);
});
