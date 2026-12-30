import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { arrange } from '../src/arrange';
import { type Instrument, THUMBNAIL } from '../src/messages';
import { readMusicXml } from '../src/musicxml';
import { sketch } from '../src/thumbnail';
import { bar, piano, play } from './piano';

const width = THUMBNAIL.width / THUMBNAIL.space;
const drawn = (xml: string, instrument: Instrument = 'piano') => sketch(xml, instrument, width)!;
const heads = (xml: string) => drawn(xml).signs.filter(s => s.code >= 0xe0a2 && s.code <= 0xe0a4).map(s => s.y);
const codes = (xml: string) => drawn(xml).signs.map(s => s.code);
const whole = play('C3', 8, 2);
const rest = '<note><rest measure="yes"/><duration>8</duration><voice>1</voice><staff>1</staff></note>';

describe('the small picture of a piece', () => {
    it('has the melody on its lines, with stems and beams', () => {
        const xml = piano([bar(play('E4', 2, 1) + play('G5', 1, 1) + play('A5', 1, 1) + play('C4', 4, 1), whole)]);
        expect(heads(xml)).toEqual([4, -0.5, -1, 5]);
        const { beams, lines } = drawn(xml);
        expect(beams).toHaveLength(1);
        // Ledger lines for A5 and C4.
        expect(lines.filter(l => l.y === l.toY && !l.isFaint).map(l => l.y)).toEqual([-1, 5]);
    });
    it('begins with the first notes, not with empty bars', () => expect(heads(piano([bar(rest, whole), bar(play('E4', 8, 1), whole)]))).toEqual([4]));
    it('writes accidentals once in a bar, and only if the key does not have them', () => {
        const signs = (fifths: number) => codes(piano([bar(play('F#4', 4, 1) + play('F#4', 4, 1), whole)], fifths)).filter(c => c === 0xe262).length;
        expect([signs(0), signs(1)]).toEqual([1, 1]);
        const natural = piano([bar(play('F4', 8, 1), whole)], 1);
        expect(codes(natural)).toContain(0xe261);
    });
    it('follows a new clef within a bar', () => {
        const change = '<attributes><clef number="1"><sign>F</sign><line>4</line></clef></attributes>';
        const xml = piano([bar(play('G4', 4, 1) + change + play('G2', 4, 1), whole)]);
        expect(heads(xml)).toEqual([3, 4]);
        expect(codes(xml)).toContain(0xe07c);
    });
    it('follows a clef at the end of a bar, or in one without a melody', () => {
        const change = '<attributes><clef number="1"><sign>F</sign><line>4</line></clef></attributes>';
        const last = bar(play('G2', 8, 1), whole);
        for (const bars of [[bar(play('G4', 8, 1) + change, whole), last], [bar(play('G4', 8, 1), whole), bar(change + rest, whole), last]]) {
            expect(heads(piano(bars))).toEqual([3, 4]);
            expect(codes(piano(bars)).filter(c => c === 0xe07c)).toHaveLength(1);
        }
    });
    it('writes notes below an octave line as in the score', () => {
        const line = (type: string) => `<direction><direction-type><octave-shift type="${type}" size="8"/></direction-type><staff>1</staff></direction>`;
        const xml = piano([bar(line('down') + play('G6', 4, 1) + line('stop') + play('G4', 4, 1), whole)]);
        expect(heads(xml)).toEqual([-0.5, 3]);
    });
    it('leaves out notes that go to the other staff, and moves high ones into view', () => {
        expect(heads(piano([bar(play('G4', 4, 1) + play('C2', 4, 1).replace('<staff>1', '<staff>2'), whole)]))).toEqual([3]);
        const [high] = heads(piano([bar(play('A6', 8, 1), whole)]));
        expect(high * THUMBNAIL.space + THUMBNAIL.above).toBeGreaterThan(0);
    });
    it('also finds notes that begin late', () => {
        const empty = Array.from({ length: 40 }, () => bar(rest, whole));
        expect(heads(piano([...empty, bar(play('E4', 8, 1), whole)]))).toEqual([4]);
    });
    it('shows the melody of a piece to strum', () => {
        const source = piano([bar(play('E5', 4, 1) + play('G5', 4, 1), play('C3 G3', 8, 2))]);
        expect(heads(arrange(source, 'guitar', 'strum', 0).xml)).toHaveLength(2);
    });
    it('is empty without notes', () => {
        for (const instrument of ['piano', 'guitar'] as const) expect(sketch(piano([bar(rest, '')]), instrument, width)).toBeNull();
    });
    it('is tablature for guitar and ukulele', () => {
        const source = piano([play('C4 E4', 4, 1) + play('G4', 4, 1)]);
        const { texts, signs, lines } = drawn(source, 'ukulele');
        expect(texts.map(t => t.text)).toEqual(['0', '0', '0']); // The fourth string of a ukulele is a high G.
        expect(new Set(texts.map(t => t.x)).size).toBe(2);
        expect(signs).toHaveLength(1);
        expect(lines.filter(l => l.isFaint)).toHaveLength(4);
        expect(drawn(source, 'guitar').lines.filter(l => l.isFaint)).toHaveLength(6);
    });
    it('is the first chords of a piece to strum, each once', () => {
        const bars = ['C3 E3 G3', 'G2 B2 D3', 'C3 E3 G3', 'F2 A2 C3'].map(chord => bar(play('G4', 8, 1), play(chord, 8, 2)));
        const { texts, dots } = drawn(arrange(piano(bars), 'guitar', 'strum', 0).xml, 'guitar');
        expect(texts.map(t => t.text)).toEqual(['C', 'G', 'F']);
        // Three fingers for C.
        expect(dots.filter(d => !d.isOpen && d.x < 8)).toHaveLength(3);
    });
    it.each(readdirSync('../app/assets/examples').filter(f => f.endsWith('.mxl')))('fits the example %s', name => {
        const { signs } = drawn(readMusicXml(new Uint8Array(readFileSync(`../app/assets/examples/${name}`))));
        expect(signs.length).toBeGreaterThan(5);
        expect(drawn(readMusicXml(new Uint8Array(readFileSync(`../app/assets/examples/${name}`))), 'guitar').texts.length).toBeGreaterThan(3);
        // Nothing is cut off at the top or the bottom.
        for (const { y } of signs) expect(y * THUMBNAIL.space + THUMBNAIL.above).toSatisfy((at: number) => at > 0 && at < THUMBNAIL.height);
    });
});
