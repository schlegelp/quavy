import { describe, expect, it } from 'vitest';
import { createDrag, type Track } from '../src/drag';

/** A track with a good place every 100 pixels. */
function setUp(from = 500, axis: 'x' | 'y' = 'x') {
    const moves: number[] = [];
    const rests: number[] = [];
    const track: Track = { from, least: 0, most: 1000, restAt: p => Math.round(p / 100) * 100, onMove: p => void moves.push(p), onRest: p => void rests.push(p) };
    const drag = createDrag(() => axis, () => track);
    /** Moves the finger evenly, from one place to another. */
    const swipe = (a: number, b: number, ms: number, wait = 0) => {
        drag.down({ x: a, y: a, at: 0 });
        for (let t = 10; t <= ms; t += 10) {
            const along = a + ((b - a) * t) / ms;
            drag.move(axis === 'x' ? { x: along, y: a, at: t } : { x: a, y: along, at: t });
        }
        drag.up(ms + wait);
    };
    const glide = () => {
        for (let i = 0; i < 300 && !rests.length; i++) drag.step(16);
    };
    return { drag, moves, rests, swipe, glide };
}

describe('moving the score with a finger', () => {
    it('stays under the finger, and rests at a good place', () => {
        const { moves, rests, swipe, glide } = setUp();
        swipe(300, 160, 1000, 200);
        expect(moves.at(-1)! - 500).toBeGreaterThan(120);
        expect(moves.at(-1)! - 500).toBeLessThanOrEqual(140);
        expect(rests).toEqual([]);
        glide();
        expect(rests).toEqual([600]);
        expect(moves.at(-1)).toBe(600);
    });
    it('goes further after a flick, without turning back', () => {
        const { moves, rests, swipe, glide } = setUp(100);
        swipe(300, 200, 50);
        glide();
        expect(rests[0]).toBeGreaterThan(400);
        expect(moves.every((p, i) => !i || p >= moves[i - 1])).toBe(true);
    });
    it('goes back when the finger moves to the right, but not past the start', () => {
        const { rests, swipe, glide } = setUp(150);
        swipe(100, 300, 60);
        glide();
        expect(rests).toEqual([0]);
    });
    it('leaves taps alone', () => {
        const { drag, moves, swipe } = setUp();
        swipe(300, 306, 50);
        expect([moves, drag.isTap()]).toEqual([[], true]);
    });
    it('ignores movements in the other direction', () => {
        const { drag, moves } = setUp();
        drag.down({ x: 100, y: 100, at: 0 });
        expect(drag.move({ x: 112, y: 180, at: 50 })).toBe(false);
        expect(moves).toEqual([]);
    });
    it('can be stopped by a touch, which is then no tap', () => {
        const { drag, rests, swipe, moves } = setUp(100);
        swipe(300, 200, 50);
        drag.step(50);
        const stopped = moves.at(-1)!;
        drag.down({ x: 200, y: 200, at: 100 });
        drag.step(500);
        expect([moves.at(-1), rests, drag.isTap()]).toEqual([stopped, [], false]);
        drag.up(700);
        drag.finish();
        expect(rests).toEqual([Math.round(stopped / 100) * 100]);
    });
    it('finishes at once when something else needs it', () => {
        const { drag, rests, swipe } = setUp(100, 'y');
        swipe(300, 200, 50);
        drag.finish();
        drag.finish();
        expect(rests).toHaveLength(1);
    });
});
