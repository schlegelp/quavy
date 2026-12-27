import { describe, expect, it } from 'vitest';
import { practiceOf } from '../src/piece';
import { type Step, Waiter } from '../src/waiter';
import { back, load, note, scoreOf, start } from './scores';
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
    it('keeps up with broken octaves and repeated notes', () => {
        const line = (midis: number[], gap: number) => wait(steps(...midis.map(m => [m]), [55]), midis.map((midi, i) => ({ midi, at: 1 + i * gap })));
        expect(line([48, 60, 48, 60, 48, 60, 48, 60], 0.2)).toBe(8);
        expect(line([48, 60, 72, 60, 48, 60, 72, 60], 0.25)).toBe(8);
        expect(line([60, 60, 60, 60, 60, 60], 0.35)).toBe(6);
    });
    it('ignores knocks', () => expect(wait(tune, [], { bumps: [1, 2, 3] })).toBe(0));
    it('starts in the middle', () => {
        expect(wait(tune, each([67]), { from: 1900 })).toBe(3);
        expect(wait(tune, [], { from: 1000 })).toBe(2);
    });
});

describe('notes to wait for', () => {
    const piano = [start(2) + note('D', 5, 1, { isGrace: true }) + note('C', 5, 1, { tie: 'start' }) + back + note('C', 3, 2), note('C', 5, 1, { tie: 'stop' }) + back + note('G', 2, 2)];
    const voice = [start(1) + note('E', 5, 1), note('F', 5, 1)];
    const song = load(scoreOf(voice, piano));

    it('leaves out the voice, grace notes and the end of ties', () => {
        const { steps, end } = practiceOf(song, 'piano');
        expect(steps.map(s => [s.tick, ...s.midis.sort()])).toEqual([[0, 48, 72], [3840, 43]]);
        expect(end).toBe(7680);
    });
    it('can wait for one hand only', () => {
        expect(practiceOf(song, 'piano', 'right').steps).toEqual([{ tick: 120, midis: [72] }]);
        expect(practiceOf(song, 'piano', 'left').steps).toEqual([{ tick: 0, midis: [48] }, { tick: 3840, midis: [43] }]);
    });
    it('puts notes together that a septuplet ends beside', () => {
        const seven = Array.from({ length: 7 }, () => '<note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>2</voice><type>16th</type><time-modification><actual-notes>7</actual-notes><normal-notes>4</normal-notes></time-modification><staff>2</staff></note>').join('');
        const quarter = (step: string, octave: number, staff: number) => `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>28</duration><voice>${staff}</voice><type>quarter</type><staff>${staff}</staff></note>`;
        const bar = start(2).replace('<divisions>1<', '<divisions>28<') + quarter('G', 5, 1) + quarter('A', 5, 1) + '<backup><duration>56</duration></backup>' + seven + quarter('D', 3, 2);
        expect(practiceOf(load(scoreOf([bar])), 'piano').steps.at(-1)!.midis.sort()).toEqual([50, 81]);
        expect(practiceOf(load(scoreOf([bar])), 'piano').steps).toHaveLength(8);
    });
    it('leaves out hidden notes', () => expect(practiceOf(load(scoreOf([start(1) + note('E', 5, 1).replace('<note>', '<note print-object="no">'), note('F', 5, 1)])), 'piano').steps.map(s => s.midis)).toEqual([[77]]));
    it('is where the player sees the note after a grace note', () => {
        const [step] = practiceOf(load(scoreOf([start(1) + note('D', 5, 1, { isGrace: true }) + note('C', 5, 1)])), 'piano').steps;
        expect(step.tick).toBe(120);
    });
    it('leaves out the voice when the piano has a part for each hand', () => {
        const parts = scoreOf([start(1) + note('E', 5, 1)], [start(1) + note('C', 5, 1)], [start(1) + note('C', 3, 1)]);
        const named = ['Voice', 'Piano', 'Piano'].reduce((xml, name) => xml.replace('<part-name/>', `<part-name>${name}</part-name>`), parts);
        expect(practiceOf(load(named), 'piano').steps.map(s => s.midis.sort())).toEqual([[48, 72]]);
        expect(practiceOf(load(named), 'piano', 'right').steps.map(s => s.midis)).toEqual([[72]]);
    });
    it('knows the part of the instrument', () => {
        const parts = (...names: string[]) => names.reduce((xml, name) => xml.replace('<part-name/>', `<part-name>${name}</part-name>`), scoreOf([start(1) + note('E', 5, 1)], [start(1) + note('C', 4, 1)]));
        const heard = (xml: string, instrument: 'piano' | 'guitar') => practiceOf(load(xml), instrument).steps.flatMap(s => s.midis);
        expect(heard(parts('Voice', 'Piano'), 'piano')).toEqual([60]);
        expect(heard(parts('Guitar', 'Piano'), 'guitar')).toEqual([76]);
        expect(practiceOf(song, 'guitar').steps[0].midis).toEqual([76]);
    });
    it('leaves out a third staff only if it is sung', () => {
        const three = (words: string) => [start(3) + note('G', 5, 1).replace('</note>', `${words}</note>`) + back + note('C', 4, 2) + back + note('C', 3, 3)];
        const heard = (words: string) => practiceOf(load(scoreOf(three(words))), 'piano').steps[0].midis.sort();
        expect(heard('')).toEqual([48, 60, 79]);
        expect(heard('<lyric><text>la</text></lyric>')).toEqual([48, 60]);
    });
    it('waits for a note that is tied to a grace note', () => {
        const bars = [start(1) + note('C', 5, 1, { tie: 'start', isGrace: true }) + note('C', 5, 1, { tie: 'stop' }), note('F', 5, 1)];
        expect(practiceOf(load(scoreOf(bars)), 'piano').steps.map(s => s.midis)).toEqual([[72], [77]]);
    });
    it('takes all parts when none is a piano', () => expect(practiceOf(load(scoreOf(voice)), 'piano').steps.map(s => s.midis)).toEqual([[76], [77]]));
    it('leaves out notes that a phone can hardly hear', () => {
        const low = [start(2) + note('E', 5, 1) + back + note('C', 1, 2), note('C', 8, 1) + back + note('C', 3, 2)];
        expect(practiceOf(load(scoreOf(low)), 'piano').steps.map(s => s.midis)).toEqual([[76], [48]]);
    });
});
