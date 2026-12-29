import { describe, expect, it } from 'vitest';
import { moveRests, restOffset } from '../src/rest-drawing';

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

describe('rests at the same time', () => {
    /** Places an upper and a lower rest, both in the middle at first. The answer is how far each one moves. */
    const place = (upper: number, lower: number, style: object | null = null) => {
        const helper = { reserveBeatSlot() {}, applyRestCollisionOffset: () => 99 };
        moveRests({ bar: { isMultiVoice: true }, collisionHelper: helper, emitBeatSkyline() {} } as never);
        const rest = (index: number, duration: number) => ({ id: index, isRest: true, displayStart: 0, duration, playbackDuration: 3840 / duration, voice: { index }, style: index ? style : null }) as never;
        const move = helper.applyRestCollisionOffset as unknown as (beat: never, y: number, step: number) => number;
        return [move(rest(0, upper), 4, 1), move(rest(1, lower), 4, 1)];
    };
    it('stand below each other, or as one if they are equal', () => {
        expect(place(4, 8)).toEqual([0, 6]);
        expect(place(8, 8)).toEqual([0, 0]);
    });
    it('leave hidden ones where they are', () => expect(place(4, 8, {})).toEqual([0, 0]));
});
