import * as alphaTab from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { practiceOf } from '../src/piece';
import { type Step, Waiter } from '../src/waiter';
import { type Played, RATE, soundOf } from './sounds';

const END = 9600;
const steps = (...midis: number[][]): Step[] => midis.map((m, i) => ({ tick: i * 960, midis: m }));
/** One note or chord per second, from the first second on. */
const each = (...midis: number[][]): Played[] => midis.flatMap((m, i) => m.map(midi => ({ midi, at: 1 + i })));

/** The step it waits for after all of this, counted from 0. */
function wait(piece: Step[], played: Played[], { from = 0, bumps = [] as number[] } = {}): number {
    const waiter = new Waiter({ steps: piece, end: END }, RATE);
    waiter.goTo(from);
    const sound = soundOf(played, Math.max(1, ...played.map(p => p.at), ...bumps) + 0.8, bumps);
    let tick = -1;
    for (let i = 0; i < sound.length; i += 500) tick = waiter.push(sound.subarray(i, i + 500))?.tick ?? tick;
    return tick / 960;
}

describe('waiting for the right notes', () => {
    const tune = steps([60], [64], [67], [72]);
    it('stays at the first note when nothing is played', () => expect(wait(tune, [])).toBe(0));
    it('goes on with each right note', () => {
        expect(wait(tune, each([60]))).toBe(1);
        expect(wait(tune, each([60], [64], [67]))).toBe(3);
    });
    it('ends after the last note', () => expect(wait(tune, each([60], [64], [67], [72]))).toBe(END / 960));
    it('does not go on with a wrong note', () => {
        for (const wrong of [58, 59, 61, 62, 65]) expect(wait(tune, each([wrong])), String(wrong)).toBe(0);
    });
    it('goes on when the right note follows a wrong one', () => expect(wait(tune, each([60], [65], [64]))).toBe(2));
    it('does not go on when a note is left out', () => expect(wait(tune, each([60], [67], [72]))).toBe(1));
    it('waits for every note of a chord', () => {
        const chords = steps([48, 64, 67], [50, 65, 69]);
        expect(wait(chords, each([48, 64]))).toBe(0);
        expect(wait(chords, each([48, 64, 67]))).toBe(1);
    });
    it('accepts a broken chord', () => {
        const broken = [48, 64, 67].map((midi, i) => ({ midi, at: 1 + i * 0.2 }));
        expect(wait(steps([48, 64, 67], [50]), broken)).toBe(1);
    });
    it('needs a new stroke for the same note again', () => {
        const same = steps([60], [60], [60]);
        expect(wait(same, each([60]))).toBe(1);
        expect(wait(same, each([60], [60]))).toBe(2);
    });
    it('keeps up with fast notes', () => {
        const fast = [60, 62, 64, 65, 67, 69, 71, 72];
        expect(wait(steps(...fast.map(m => [m]), [74]), fast.map((midi, i) => ({ midi, at: 1 + i * 0.16 })))).toBe(8);
    });
    it('ignores knocks', () => expect(wait(tune, [], { bumps: [1, 2, 3] })).toBe(0));
    it('starts in the middle', () => {
        expect(wait(tune, each([67]), { from: 1900 })).toBe(3);
        expect(wait(tune, [], { from: 1000 })).toBe(2);
    });
    it('passes over notes that a phone can hardly hear', () => expect(wait(steps([60], [22], [22, 64], [65]), each([60], [64]))).toBe(3));
});

describe('notes to wait for', () => {
    const note = (step: string, octave: number, staff: number, inside = '', length = '<duration>4</duration>', type = 'whole') =>
        `<note>${length === '' ? '<grace/>' : ''}<pitch><step>${step}</step><octave>${octave}</octave></pitch>${length}${inside && `<tie type="${inside}"/>`}<voice>${staff}</voice><type>${type}</type><staff>${staff}</staff>${inside && `<notations><tied type="${inside}"/></notations>`}</note>`;
    const back = '<backup><duration>4</duration></backup>';
    const start = (staves: number) => `<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>${staves}</staves></attributes>`;
    const part = (id: string, bars: string[]) => `<part id="${id}">${bars.map((b, i) => `<measure number="${i + 1}">${b}</measure>`).join('')}</part>`;
    const piano = part('P2', [
        start(2) + note('D', 5, 1, '', '', 'eighth') + note('C', 5, 1, 'start') + back + note('C', 3, 2),
        note('C', 5, 1, 'stop') + back + note('G', 2, 2)
    ]);
    const voice = part('P1', [start(1) + note('E', 5, 1), note('F', 5, 1)]);
    const read = (parts: string, ids: string[]) =>
        alphaTab.importer.ScoreLoader.loadScoreFromBytes(
            new TextEncoder().encode(`<score-partwise><part-list>${ids.map(id => `<score-part id="${id}"><part-name/></score-part>`).join('')}</part-list>${parts}</score-partwise>`),
            new alphaTab.Settings()
        );
    const song = read(voice + piano, ['P1', 'P2']);

    it('leaves out the voice, grace notes and the end of ties', () => {
        const { steps, end } = practiceOf(song);
        expect(steps.map(s => [s.tick, ...s.midis.sort()])).toEqual([[0, 48, 72], [3840, 43]]);
        expect(end).toBe(7680);
    });
    it('can wait for one hand only', () => {
        expect(practiceOf(song, 'right').steps).toEqual([{ tick: 0, midis: [72] }]);
        expect(practiceOf(song, 'left').steps).toEqual([{ tick: 0, midis: [48] }, { tick: 3840, midis: [43] }]);
    });
    it('takes all parts when none is a piano', () => expect(practiceOf(read(voice, ['P1'])).steps.map(s => s.midis)).toEqual([[76], [77]]));
});
