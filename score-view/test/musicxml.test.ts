import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readHeader, readInstrument, readMusicXml, checkPages, uncertainNotes, writeMxl } from '../src/musicxml';

const score = (head: string) => `<?xml version="1.0"?><score-partwise>${head}<part id="P1"><measure number="1"/></part></score-partwise>`;

describe('reading files', () => {
    it('reads back what it packs', () => {
        const xml = score('<work><work-title>Für Elise</work-title></work>');
        const packed = writeMxl(xml);
        expect(Object.keys(unzipSync(packed))[0]).toBe('mimetype');
        expect(readMusicXml(packed)).toBe(xml);
    });
    it('uses the file named in the container', () => {
        const packed = zipSync({
            'a.xml': strToU8('<other/>'),
            'META-INF/container.xml': strToU8('<container><rootfiles><rootfile full-path="b.xml"/></rootfiles></container>'),
            'b.xml': strToU8(score(''))
        });
        expect(readMusicXml(packed)).toBe(score(''));
    });
    it('reads UTF-16 longer than one block', () => {
        const xml = score(`<work><work-title>${'Prélude '.repeat(2000)}</work-title></work>`);
        const bytes = new Uint8Array(2 + xml.length * 2);
        bytes.set([0xff, 0xfe]);
        for (let i = 0; i < xml.length; i++) bytes.set([xml.charCodeAt(i) & 255, xml.charCodeAt(i) >> 8], 2 + i * 2);
        expect(readMusicXml(bytes)).toBe(xml);
    });
    it('reads files with one byte per letter', () => {
        const xml = score('<work><work-title>Für Elise</work-title></work>').replace('?>', ' encoding="ISO-8859-1"?>');
        const read = readMusicXml(Uint8Array.from(xml, c => c.charCodeAt(0)));
        expect(read).toBe(xml.replace('ISO-8859-1', 'UTF-8'));
    });
    it('explains what is wrong', () => {
        expect(() => readMusicXml(strToU8('hello'))).toThrow('not a MusicXML score');
        expect(() => readMusicXml(new Uint8Array([0x50, 0x4b, 1, 2]))).toThrow('damaged');
        expect(() => readMusicXml(zipSync({ 'readme.txt': strToU8('x') }))).toThrow('no score');
    });
});

describe('title and composer', () => {
    it('finds both and undoes escaping', () =>
        expect(
            readHeader(score('<work><work-title>Rock &amp; Roll &#233;</work-title></work><identification><creator type="composer">J. S.\n  Bach</creator></identification>'))
        ).toEqual({ title: 'Rock & Roll é', composer: 'J. S. Bach' }));
    it('falls back to the movement title', () =>
        expect(readHeader(score('<work><work-title/></work><movement-title>Aria</movement-title>'))).toEqual({ title: 'Aria', composer: '' }));
});

describe('instrument', () => {
    const part = (name: string, program = '') => `<score-part id="P1"><part-name>${name}</part-name>${program && `<midi-instrument id="I1"><midi-program>${program}</midi-program></midi-instrument>`}</score-part>`;
    const of = (...parts: string[]) => readInstrument(score(`<part-list>${parts.join('')}</part-list>`));
    it('is found by name or sound', () => {
        for (const name of ['Classical Guitar', 'Guitarra', 'Gitarre', 'Chitarra', 'Guitare']) expect(of(part(name)), name).toBe('guitar');
        expect(of(part('Voice', '25'))).toBe('guitar');
        expect(of(part('Soprano Ukulele', '25'))).toBe('ukulele');
    });
    it('is left open for others, and for several at once', () => {
        expect(of(part('Piano', '1'))).toBeUndefined();
        expect(of(part('Bass Guitar', '34'))).toBeUndefined();
        expect(of(part('Guitar'), part('Voice'))).toBeUndefined();
        expect(readInstrument('<score-partwise/>')).toBeUndefined();
    });
});

describe('pages that were hard to read', () => {
    /** The notes of a page as the engine writes them. The first ones are uncertain. */
    const page = (number: number | null, notes: number, uncertain: number) =>
        Array.from({ length: notes }, (_, i) => `<note><!-- imgpos: ${i}, -5 ${number === null ? '' : `page: ${number} `}-->${i < uncertain ? '<!-- uncertain -->' : ''}<rest/></note>`).join('');

    it('need many uncertain notes, and a large share', () => {
        expect(checkPages(page(1, 100, 8) + page(2, 100, 7) + page(3, 200, 9) + page(4, 200, 10), 4)).toEqual({ unclear: [1, 4], empty: [] });
    });
    it('also have few notes, such as sideways pages', () => {
        expect(checkPages(page(1, 100, 0) + page(2, 6, 3) + page(3, 6, 2), 3)).toEqual({ unclear: [2], empty: [] });
    });
    it('are not the ones without notes, such as covers', () => {
        expect(checkPages(page(2, 100, 0), 3)).toEqual({ unclear: [], empty: [1, 3] });
    });
    it('are counted from 1, also without a page number', () => {
        expect(checkPages(page(null, 20, 20) + page(2, 20, 0), 2)).toEqual({ unclear: [1], empty: [] });
    });
});

it('finds the uncertain notes of a scan, and the first bar with one', () => {
    const bars = ['<note/>', '<note/>', '<note><!-- uncertain --></note>', '<note><!-- uncertain --></note><note><!-- uncertain --></note>'];
    const part = (name: string, bars: string[]) => `<part id="${name}">${bars.map((b, i) => `<measure number="${i + 1}">${b}</measure>`).join('')}</part>`;
    const score = (...parts: string[]) => `<score-partwise><part-list/>${parts.join('')}</score-partwise>`;
    expect(uncertainNotes(score(part('P1', bars)))).toEqual({ count: 3, bar: 2 });
    expect(uncertainNotes(score(part('P1', ['', '', '', '']), part('P2', ['', bars[2]])))).toEqual({ count: 1, bar: 1 });
    expect(uncertainNotes(score(part('P1', ['', ''])))).toMatchObject({ count: 0 });
    const rests = '<attributes><measure-style><multiple-rest>4</multiple-rest></measure-style></attributes>';
    expect(uncertainNotes(score(part('P1', [rests, bars[2]])))).toEqual({ count: 1, bar: 1 });
});
