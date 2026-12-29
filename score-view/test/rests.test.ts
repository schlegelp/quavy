import { describe, expect, it } from 'vitest';
import { restOffset } from '../src/rest-drawing';

describe('rests among the notes of another voice', () => {
    // Half a space is 1, so lines are 2 apart. An eighth rest reaches 2 up and 2 down.
    const move = (isUpper: boolean, ...notes: [number, number][]) => restOffset(8, isUpper, 4, 1, notes.map(([top, bottom]) => ({ top, bottom })));
    it('go up in the upper voice and down in the others', () => {
        expect(move(true, [-1, 14])).toBe(-8);
        expect(move(false, [-2, 5])).toBe(4);
    });
    it('move by whole spaces, as far as needed', () => {
        expect(move(true, [3, 10])).toBe(-4);
        expect(move(false, [-4, 2.5])).toBe(2);
        // A rest that would only just touch the note goes one further.
        expect(move(true, [2, 10])).toBe(-6);
    });
    it('stay where they are if there is room', () => {
        expect(move(true, [6, 14])).toBe(0);
        expect(move(false, [-6, 2])).toBe(0);
        expect(move(true)).toBe(0);
    });
    it('also get out of the way of a second chord at the same time', () => expect(move(true, [3, 8], [-1, 1])).toBe(-8));
});
