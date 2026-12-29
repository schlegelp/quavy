import { describe, expect, it } from 'vitest';
import { createFolding } from '../src/folding';

/** Scrolls to these places one after the other. */
const scroll = (places: number[], end = 2000) => {
    const folding = createFolding();
    return places.map(y => folding.follow(y, end, 100));
};

describe('folding the bar on the home page', () => {
    it('folds on the way down and comes back on the way up', () => expect(scroll([50, 120, 300, 290, 270])).toEqual([false, true, true, true, false]));
    it('adds up slow movements', () => expect(scroll([104, 108, 112, 116, 108, 100, 90].map(y => y + 200)).slice(1)).toEqual([true, true, true, true, true, false]));
    it('ignores a finger that rests on the screen', () => expect(scroll([300, 294, 299, 293, 298]).every(Boolean)).toBe(true));
    it('is always there at the top', () => expect(scroll([500, 110, 100, 0]).at(-1)).toBe(false));
    it('comes back when the list gets shorter or jumps to the top', () => {
        const folding = createFolding();
        expect(folding.follow(800, 2000, 100)).toBe(true);
        expect(folding.follow(800, 60, 100)).toBe(false);
    });
    it('ignores that the list moves when its content gets longer', () => {
        const folding = createFolding();
        for (const y of [800, 780, 760]) folding.follow(y, 2000, 100);
        expect(folding.follow(800, 2040, 100)).toBe(false);
        expect(folding.follow(820, 2040, 100)).toBe(true);
    });
    it('stays folded when an iPhone swings back from the end', () => expect(scroll([1900, 2000, 2080, 2030, 2000]).every(Boolean)).toBe(true));
});
