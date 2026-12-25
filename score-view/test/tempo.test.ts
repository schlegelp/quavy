import { describe, expect, it } from 'vitest';
import { isOnlyTempoMark, isTempoMark, startTempo, tempoOf } from '../src/speed';
import { unfold } from '../src/unfold';

const four = { beats: 4, beatType: 4 };
const cut = { beats: 2, beatType: 2 };
const six = { beats: 6, beatType: 8 };

describe('speed marks', () => {
    it('reads numbers, and finds out from the time signature which note they count', () => {
        // As the text model reads them: it does not know the notes before the "=".
        expect(tempoOf('√= 80 leggero', four)).toBe(80);
        expect(tempoOf('Allegro d= 80', { beats: 2, beatType: 4 })).toBe(80);
        expect(tempoOf('d= 60', cut)).toBe(120);
        expect(tempoOf('=138', cut)).toBe(138);
        expect(tempoOf('= ca. 60', six)).toBe(90);
        expect(tempoOf('=132', six)).toBe(66);
        expect(tempoOf('=144', { beats: 6, beatType: 4 })).toBe(144);
        expect(tempoOf('=80', { beats: 6, beatType: 4 })).toBe(80);
        expect(tempoOf('Moderately, in 2 (d = 72)', four)).toBe(144);
        expect(tempoOf('Moderato. M.M. 108.', four)).toBe(108);
    });
    it('puts words in the usual order', () => {
        const speeds = ['Sehr langsam', 'Slowly', 'Andante', 'Andante con moto', 'Moderately', 'Allegretto', 'Allegro ma non troppo', 'Allegro', 'Vivace', 'Presto'].map(mark => tempoOf(mark, four)!);
        expect(speeds).toEqual([...speeds].sort((a, b) => a - b));
        expect(tempoOf('Tempo diValse.', { beats: 3, beatType: 4 })).toBe(116);
    });
    it('takes longer beats into account', () => {
        expect(tempoOf('Moderately, in 2 (d = 1 beat)', four)).toBeGreaterThan(1.3 * tempoOf('Moderately', four)!);
        expect(tempoOf('Andante', six)).toBeGreaterThan(tempoOf('Andante', four)!);
    });
    it('is not slower in short beats than without a mark', () => {
        const seven = { beats: 7, beatType: 8 };
        expect(tempoOf('Allegro', seven)).toBeGreaterThan(startTempo('', seven, 1));
    });
    it('understands "not"', () => {
        for (const mark of ['Nicht schnell', 'Not too fast', 'Allegro ma non presto']) expect(tempoOf(mark, four)).toBeLessThan(tempoOf('Allegro', four)!);
    });
    it('knows titles that are nothing but a speed', () => {
        for (const text of ['Largo', 'Allegro moderato', 'Andante con moto', 'Allegro, Op. 5 No. 2']) expect(isOnlyTempoMark(text)).toBe(true);
        for (const text of ['The Slow Train', 'Waltz of the Flowers', 'Study']) expect(isOnlyTempoMark(text)).toBe(false);
    });
    it('leaves other texts alone', () => {
        for (const text of ['Words and Music by JOHN LENNON', 'Op. 25, Nr. 1', 'Gm', '4', 'Slowdown', '(1781-1858)', '= 1 beat']) expect(isTempoMark(text)).toBe(false);
    });
    it('is calm without a mark, and slower for many notes', () => {
        expect(startTempo('', four, 1)).toBe(84);
        expect(startTempo('', four, 8)).toBeLessThan(50);
        expect(startTempo('Presto', four, 4)).toBe(120);
        // A printed number is meant as it is.
        expect(startTempo('= 104', four, 12)).toBe(104);
    });
});

describe('the tempo of a score', () => {
    const note = '<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice></note>';
    const score = (start = '') => `<score-partwise><part-list/><part id="P1"><measure><attributes><divisions>1</divisions></attributes>${start}${note.repeat(4)}</measure><measure>${note.repeat(4)}</measure></part></score-partwise>`;
    const words = (text: string, more = '') => `<direction><direction-type><words>${text}</words></direction-type>${more}</direction>`;
    it('is only suggested if the score has none', () => {
        expect(unfold(score(words('Adagio', '<sound tempo="50"/>')), 'Presto').tempo).toBeNull();
        expect(unfold(score('<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>70</per-minute></metronome></direction-type></direction>')).tempo).toBeNull();
        expect(unfold(score()).tempo).toBe(84);
        const number = (text: string) => unfold(score(`<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${text}</per-minute></metronome></direction-type></direction>`)).tempo;
        // alphaTab understands the first one itself.
        expect([number('76-80'), number('ca. 76')]).toEqual([null, 76]);
        const half = '<direction><direction-type><metronome><beat-unit>half</beat-unit><per-minute>ca. 60</per-minute></metronome></direction-type></direction>';
        expect(unfold(score(half)).tempo).toBe(120);
        // Outside a direction, alphaTab does not see it.
        expect(unfold(score('<sound tempo="72"/>')).tempo).toBe(72);
    });
    it('follows the page, or else the words in the score', () => {
        expect(unfold(score(words('Adagio')), 'Moderately').tempo).toBe(94);
        expect(unfold(score(words('Adagio'))).tempo).toBe(60);
    });
});
