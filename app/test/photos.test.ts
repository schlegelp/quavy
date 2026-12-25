import { describe, expect, it } from 'vitest';
import { placeUpright, turnsOf } from '../src/photos';

describe('showing photos upright', () => {
    it('fills the width with an upright photo', () => {
        expect(placeUpright({ width: 3000, height: 4000 }, 0, 300)).toEqual({ tall: 400, width: 300, height: 400, left: 0, top: 0 });
    });
    it('makes room for a photo that lies on its side', () => {
        // Turned around its centre at (150, 200), 400 by 300 becomes 300 by 400.
        expect(placeUpright({ width: 4000, height: 3000 }, 3, 300)).toEqual({ tall: 400, width: 400, height: 300, left: -50, top: 50 });
    });
    it('guesses the turns of old scans only', () => {
        expect([turnsOf(undefined, 4000, 3000), turnsOf(undefined, 3000, 4000), turnsOf(0, 4000, 3000), turnsOf(1, 3000, 4000)]).toEqual([3, 0, 0, 1]);
    });
});
