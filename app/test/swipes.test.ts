import { describe, expect, it } from 'vitest';
import { canSwipe, isSideways, pauseSwipes, tabAfter } from '../src/swipes';

const tabs = ['index', 'favourites', 'collections'];

describe('swiping between tabs', () => {
    it.each([
        ['index', -60, 'favourites'],
        ['favourites', -60, 'collections'],
        ['favourites', 60, 'index'],
        ['index', 60, null],
        ['collections', -60, null],
        ['index', -30, null]
    ])('goes from %s by %i to %s', (current, dx, expected) => expect(tabAfter(tabs, current, dx, false)).toBe(expected));
    it('goes the other way in languages that are written from right to left', () => {
        expect(tabAfter(tabs, 'index', 60, true)).toBe('favourites');
        expect(tabAfter(tabs, 'index', -60, true)).toBeNull();
    });
    it('waits until nothing needs the touches any more', () => {
        const [first, second] = [pauseSwipes(), pauseSwipes()];
        first();
        first();
        expect(canSwipe()).toBe(false);
        second();
        expect(canSwipe()).toBe(true);
    });
    it.each([
        [20, 3, 1, true],
        [-20, 3, 1, true],
        [20, 15, 1, false],
        [5, 0, 1, false],
        [40, 0, 2, false]
    ])('takes a movement of %i and %i with %i fingers: %s', (dx, dy, numberActiveTouches, expected) => expect(isSideways({ dx, dy, numberActiveTouches })).toBe(expected));
});
