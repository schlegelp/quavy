import type * as alphaTab from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { Timeline } from '../src/timeline';

/** Lines of notes that are 100 ticks long. Each line is given by its number of notes. */
function lines(...counts: number[]) {
    let tick = 0;
    const staffSystems = counts.map((count, line) => ({
        realBounds: { x: 0, y: line * 50, w: 300, h: 40 },
        bars: [{ bars: [{ beats: Array.from({ length: count }, (_, i) => ({ onNotesX: 10 + i * 20, beat: { graceType: 0, absolutePlaybackStart: (tick += 100) - 100 } })) }] }]
    }));
    return new Timeline({ staffSystems } as unknown as alphaTab.rendering.BoundsLookup, tick);
}

describe('lines that scroll', () => {
    it('move evenly through each line, without a leap at its end', () => {
        const timeline = lines(4, 2, 4);
        expect([0, 100, 200, 399, 400, 500, 600, 1000].map(t => timeline.linesAt(t))).toEqual([0, 0.25, 0.5, 0.9975, 1, 1.5, 2, 3]);
    });
    it('find the time for a place', () => {
        const timeline = lines(4, 2, 4);
        for (const tick of [0, 50, 399, 400, 550, 600, 1000]) expect(timeline.tickAtLines(timeline.linesAt(tick))).toBeCloseTo(tick);
        expect(timeline.tickAtLines(-1)).toBe(0);
    });
    it('can have a line without notes of its own', () => {
        const timeline = lines(2, 0, 2);
        expect(timeline.linesAt(100)).toBe(0.5);
        expect(timeline.linesAt(200)).toBe(2);
        expect(timeline.tickAtLines(1.5)).toBe(200);
    });
    it('do not fail without any notes', () => {
        const timeline = lines(0);
        expect([timeline.linesAt(5), timeline.tickAtLines(3)]).toEqual([0, 0]);
    });
});
