import type * as alphaTab from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { ballAt, hopHeight, landingsOf, Lights, momentsOf, pulsesOf } from '../src/markers';
import { Timeline } from '../src/timeline';
import { bar, piano, play } from './piano';
import { load } from './scores';

/** A line for each list of ticks, with 1 pixel for 10 ticks. */
function timelineOf(end: number, ...lines: number[][]) {
    const staffSystems = lines.map((ticks, line) => {
        const beats = ticks.map(tick => ({ onNotesX: (tick - ticks[0]) / 10, beat: { graceType: 0, absolutePlaybackStart: tick }, notes: [{ noteHeadBounds: { y: 100 * line + 20 } }] }));
        return { realBounds: { x: 0, y: 100 * line, w: 400, h: 80 }, bars: [{ bars: [{ visualBounds: { y: 100 * line + 10 }, beats }] }] };
    });
    return new Timeline({ staffSystems } as unknown as alphaTab.rendering.BoundsLookup, end);
}
const quarters = [0, 960, 1920, 2880];

describe('notes that light up', () => {
    const score = load(piano([bar(play('E5', 4, 1) + play('D5', 4, 1), play('C3', 8, 2))]));
    it('are those that sound at the time, in both hands', () => {
        const moments = momentsOf(score);
        expect(moments.map(m => [m.tick, m.names.length])).toEqual([[0, 2], [1920, 2], [3840, 0]]);
        // The long note of the left hand goes on.
        expect(moments[0].names.filter(n => moments[1].names.includes(n))).toHaveLength(1);
    });
    it('go out again', () => {
        const surface = document.createElement('div');
        surface.innerHTML = '<g class="a"></g><g class="b"></g>';
        const lights = new Lights(surface, [{ tick: 0, names: ['a'] }, { tick: 10, names: ['b'] }]);
        const lit = () => [...surface.querySelectorAll('.lit')].map(el => el.classList[0]);
        lights.show(5);
        expect(lit()).toEqual(['a']);
        lights.show(10);
        expect(lit()).toEqual(['b']);
        lights.show(-1);
        expect(lit()).toEqual([]);
    });
});

describe('the ball', () => {
    it('knows the beats of simple and compound time', () => {
        const time = (timeSignatureNumerator: number, timeSignatureDenominator: number, length: number) => pulsesOf([{ start: 100, timeSignatureNumerator, timeSignatureDenominator, calculateDuration: () => length }]);
        expect(time(3, 4, 2880)).toEqual([100, 1060, 2020]);
        expect(time(6, 8, 2880)).toEqual([100, 1540]);
        // An upbeat.
        expect(time(4, 4, 480)).toEqual([100]);
    });
    it('lands on beats, and on notes in between if there is time', () => {
        const ticks = (points: number[], least: number) => landingsOf(timelineOf(3840, points), quarters, least).map(l => l.tick);
        expect(ticks([0, 480, 720, 960], 300)).toEqual([0, 480, 960, 1920, 2880]);
        expect(ticks([0, 480, 960], 500)).toEqual(quarters);
    });
    it('goes from note to note, and to the end of a line', () => {
        const timeline = timelineOf(3840, [0, 960], [1920, 2880]);
        const landings = landingsOf(timeline, quarters, 300);
        expect(ballAt(landings, 480, timeline)).toMatchObject({ x: 48, y: 20, line: 0, share: 0.5 });
        expect(ballAt(landings, 1440, timeline)).toMatchObject({ x: 248, line: 0, share: 0.5 });
        expect(ballAt(landings, 1920, timeline)).toMatchObject({ x: 0, y: 120, line: 1, share: 0 });
        expect(ballAt([], 0, timeline)).toBeNull();
    });
    it('hops higher if it has more time', () => expect([100, 400, 5000].map(hopHeight)).toEqual([7.5, 30, 42]));
});
