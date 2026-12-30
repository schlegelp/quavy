import { expect, it } from 'vitest';
import { all, child } from '../src/xml';
import { parseScore } from '../src/score';
import { forPaper } from '../src/unfold';
import { bar, piano, play } from './piano';

const whole = bar(play('E5', 8, 1), play('C3', 8, 2));
const barline = (direction: string) => `<barline location="right"><repeat direction="${direction}"/></barline>`;

it('keeps repeat signs for paper, and marks an upbeat', () => {
    const upbeat = play('E5', 2, 1) + '<backup><duration>2</duration></backup>' + play('C3', 2, 2);
    const { doc, bars } = parseScore(forPaper(piano([upbeat, whole, whole + barline('backward')]), 'Andante'));
    expect(bars[0]).toHaveLength(3);
    expect(all(doc.documentElement, 'repeat')).toHaveLength(1);
    expect(bars[0].map(m => m.getAttribute('implicit'))).toEqual(['yes', null, null]);
    expect(bars[0].map(m => m.getAttribute('number'))).toEqual(['0', '1', '2']);
    expect(child(child(bars[0][0], 'direction')!, 'direction-type')!.textContent).toBe('Andante');
});
