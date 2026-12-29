import { describe, expect, it } from 'vitest';
import { isSideways, tabAfter } from '../src/swipes';

const tabs = ['index', 'favourites', 'collections'];

describe('swiping between tabs', () => {
    it.each([
        ['index', -60, 'favourites'],
        ['favourites', -60, 'collections'],
        ['favourites', 60, 'index'],
        ['index', 60, null],
        ['collections', -60, null],
        ['index', -30, null]
    ])('goes from %s by %i to %s', (current, dx, expected) => expect(tabAfter(tabs, current, dx)).toBe(expected));
    it.each([
        [20, 3, 1, true],
        [-20, 3, 1, true],
        [20, 15, 1, false],
        [5, 0, 1, false],
        [40, 0, 2, false]
    ])('takes a movement of %i and %i with %i fingers: %s', (dx, dy, numberActiveTouches, expected) => expect(isSideways({ dx, dy, numberActiveTouches })).toBe(expected));
});
