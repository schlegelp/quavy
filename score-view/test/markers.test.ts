import type * as alphaTab from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { ballAt, hopHeight, landingsOf, Lights, momentsOf, pulsesOf, type Speed, speedsOf } from '../src/markers';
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
/** Quarter notes per minute. */
const speed = (tempo: number, tick = 0): Speed => ({ tick, perMs: (tempo * 960) / 60000 });

describe('notes that light up', () => {
    const score = load(piano([bar(play('E5', 4, 1) + play('D5', 4, 1), play('C3', 8, 2))]));
    it('are those that sound at the time, in both hands', () => {
        const moments = momentsOf(score);
        expect(moments.map(m => [m.tick, m.names.length])).toEqual([[0, 2], [1920, 2], [3840, 0]]);
        // The long note of the left hand goes on.
        expect(moments[0].names.filter(n => moments[1].names.includes(n))).toHaveLength(1);
    });
    it('leaves out rests that nobody sees, and always ends', () => {
        const beat = (id: number, more: object) => ({ id, graceType: 0, isEmpty: false, isRest: false, absolutePlaybackStart: 0, playbackDuration: 960, ...more });
        const beats = [beat(1, {}), beat(2, { playbackDuration: 0 }), beat(3, { isRest: true, style: { colors: new Map([[0, { a: 0 }]]) } })];
        const moments = momentsOf({ tracks: [{ staves: [{ bars: [{ voices: [{ beats }] }] }] }] } as unknown as alphaTab.model.Score);
        expect(moments).toEqual([{ tick: 0, names: ['b1', 'b2'] }, { tick: 1, names: ['b1'] }, { tick: 960, names: [] }]);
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
        // An upbeat, of an eighth, and of a quarter and an eighth.
        expect(time(4, 4, 480)).toEqual([]);
        expect(time(4, 4, 1440)).toEqual([580]);
    });
    it('lands on beats, and on notes in between that are not too fast', () => {
        const ticks = (points: number[], ...speeds: Speed[]) => landingsOf(timelineOf(3840, points), quarters, speeds).map(l => l.tick);
        const sixteenths = [0, 240, 480, 720, 960];
        // An eighth of a second each.
        expect(ticks(sixteenths, speed(120))).toEqual([0, 240, 480, 720, 960, 1920, 2880]);
        expect(ticks(sixteenths, speed(140))).toEqual([0, 480, 960, 1920, 2880]);
        expect(ticks([...sixteenths, 1200, 1440], speed(60), speed(140, 960))).toEqual([0, 240, 480, 720, 960, 1440, 1920, 2880]);
    });
    it('lands on the first note, and on a note that a grace note has moved', () => {
        const ticks = (pulses: number[], ...lines: number[][]) => landingsOf(timelineOf(3840, ...lines), pulses, [speed(120)]).map(l => [l.tick, l.line]);
        // An upbeat shorter than the shortest hop.
        expect(ticks([120, 1080], [0, 120, 1080])).toEqual([[0, 0], [120, 0], [1080, 0]]);
        expect(ticks(quarters, [0, 960], [2040, 2880])).toEqual([[0, 0], [960, 0], [2040, 1], [2880, 1]]);
    });
    it('knows how fast a piece is, also after a change', () => {
        const words = '<direction><sound tempo="120"/></direction>';
        const whole = bar(play('E5', 8, 1), play('C3', 8, 2));
        const speeds = speedsOf(load(piano([`<direction><sound tempo="60"/></direction>${whole}`, words + whole])), 30);
        expect(speeds.at(-1)).toEqual(speed(60, 3840));
        expect(speeds[0]).toEqual(speed(30));
    });
    it('goes from note to note, and to the end of a line', () => {
        const timeline = timelineOf(3840, [0, 960], [1920, 2880]);
        const speeds = [speed(60)];
        const landings = landingsOf(timeline, quarters, speeds);
        const at = (tick: number) => ballAt(landings, tick, timeline, speeds)!;
        // On the note when it sounds, and for a moment after it.
        for (const tick of [0, 40]) expect(at(tick)).toMatchObject({ x: 0, y: 20, line: 0, share: 0 });
        expect(at(500).x).toBeCloseTo(48, -1);
        expect(at(955)).toMatchObject({ x: 96, share: 1 });
        expect(at(960)).toMatchObject({ x: 96, share: 0 });
        expect(at(1915)).toMatchObject({ x: 400, line: 0, share: 1 });
        expect(at(1920)).toMatchObject({ x: 0, y: 120, line: 1, share: 0 });
        expect(ballAt([], 0, timeline, speeds)).toBeNull();
    });
    it('hops higher if it has more time', () => expect([100, 400, 5000].map(hopHeight)).toEqual([7.5, 30, 42]));
});
