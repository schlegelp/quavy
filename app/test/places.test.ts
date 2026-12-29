import { describe, expect, it } from 'vitest';
import { createPlaces } from '../src/places';

const row = (key: string) => ({ key, kind: key.length > 1 ? 'heading' : 'piece' });

describe('the places of rows', () => {
    it('guesses the heights of rows that were never on the screen', () => {
        const places = createPlaces();
        const rows = [...'abcdefgh'].map(row);
        places.set(rows, 100);
        expect(places.layoutOf(2)).toEqual({ index: 2, offset: 236, length: 68 });
        [70, 90, 70, 70].forEach((height, i) => places.measured('abcd'[i], { width: 400, height }));
        expect(places.layoutOf(4)).toEqual({ index: 4, offset: 400, length: 70 });
        // The guess stays.
        for (const key of 'efg') places.measured(key, { width: 400, height: 80 });
        expect(places.layoutOf(7)).toEqual({ index: 7, offset: 640, length: 70 });
    });
    it('keeps the heights when the order changes', () => {
        const places = createPlaces();
        places.set(['a', 'b'].map(row), 0);
        places.measured('a', { width: 400, height: 50 });
        places.measured('b', { width: 400, height: 90 });
        places.set(['b', 'a'].map(row), 10);
        expect(places.layoutOf(1)).toEqual({ index: 1, offset: 100, length: 50 });
    });
    it('starts again when the screen turns', () => {
        const places = createPlaces();
        places.set(['a', 'b'].map(row), 0);
        places.measured('a', { width: 400, height: 90 });
        expect(places.layoutOf(1).length).toBe(90);
        places.measured('b', { width: 800, height: 60 });
        expect(places.layoutOf(1)).toEqual({ index: 1, offset: 60, length: 60 });
    });
    it('finds the row at a place', () => {
        const places = createPlaces();
        expect(places.rowAt(0)).toBeUndefined();
        places.set(['a', 'b', 'c'].map(row), 100);
        expect([0, 100, 167, 168, 303, 5000].map(y => places.rowAt(y)!.key)).toEqual(['a', 'a', 'a', 'b', 'c', 'c']);
    });
});
