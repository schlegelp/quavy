import { describe, expect, it } from 'vitest';
import { arrange } from '../src/arrange';
import { barLength, isRest, midiOf, QUARTER, readBar } from '../src/bar';
import { chordAt, chordName, chordsOf, kinds, notesOf, placeAllNames, placeNames, printedChords } from '../src/chords';
import type { Kind, Placed, StringInstrument } from '../src/messages';
import { hasMelody, hasStrumming, nameStrums, readInstrument } from '../src/musicxml';
import { parseScore } from '../src/score';
import { addStrings, instruments } from '../src/strings';
import { changeChord, changeTime, openStrummed, patterns, readStrumming, shapeFor, strokesOf, strumAgain } from '../src/strum';
import { unfold } from '../src/unfold';
import { all, child, textOf } from '../src/xml';

const note = (name: string, length: number, staff: number) =>
    name
        .split(' ')
        .map((n, i) => {
            const [, step, sign, octave] = /([A-G])([#b]?)(\d)/.exec(n)!;
            return `<note>${i ? '<chord/>' : ''}<pitch><step>${step}</step>${sign && `<alter>${sign === '#' ? 1 : -1}</alter>`}<octave>${octave}</octave></pitch><duration>${length}</duration><voice>${staff}</voice><staff>${staff}</staff></note>`;
        })
        .join('');
const rest = (length: number) => `<note><rest/><duration>${length}</duration><voice>1</voice><staff>1</staff></note>`;
const bar = (upper: string, lower: string, length = 8) => `${upper}<backup><duration>${length}</duration></backup>${lower}`;
const piano = (bars: string[], { fifths = 0, beats = 4 } = {}) =>
    `<score-partwise><work><work-title>Song</work-title></work><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${bars
        .map((notes, i) => `<measure number="${i + 1}">${i ? '' : `<attributes><divisions>2</divisions><key><fifths>${fifths}</fifths></key><time><beats>${beats}</beats><beat-type>4</beat-type></time><staves>2</staves></attributes>`}${notes}</measure>`)
        .join('')}</part></score-partwise>`;

const C = bar(note('E5', 4, 1) + note('G5', 4, 1), note('C3 E3 G3', 8, 2));
const G = bar(note('D5', 4, 1) + note('B4', 4, 1), note('G2 B2 D3', 8, 2));
const Am = bar(note('C5', 4, 1) + note('E5', 4, 1), note('A2 C3 E3', 8, 2));
const FtoG = bar(note('A4', 4, 1) + note('B4', 4, 1), note('F2 A2 C3', 4, 2) + note('G2 B2 D3', 4, 2));

const names = (placed: Placed[], fifths = 0) => placed.map(p => `${p.bar}/${p.at / QUARTER} ${p.chord ? chordName(p.chord, fifths) : '-'}`);
const strum = (source: string, instrument: StringInstrument = 'guitar', semitones: number | null = 0) => arrange(source, instrument, 'strum', semitones);

describe('holding chords', () => {
    const usual: Record<StringInstrument, Record<string, string>> = {
        guitar: { C: 'x32010', D: 'xx0232', E: '022100', F: '133211', G: '320003', A: 'x02220', B: 'x24442', Bb: 'x13331', Am: 'x02210', Bm: 'x24432', Dm: 'xx0231', Em: '022000', Gm: '355333', 'F#m': '244222', B7: 'x21202', G7: '320001', Dm7: 'xx0211' },
        ukulele: { C: '0003', D: '2220', E: '4442', F: '2010', G: '0232', A: '2100', Bb: '3211', Am: '2000', Bm: '4222', Dm: '2210', Em: '0432', Gm: '0231', C7: '0001', D7: '2223', G7: '0212', B7: '2322', Bdim: '4212' }
    };
    const every = Array.from({ length: 12 }, (_, root) => (Object.keys(kinds) as Kind[]).map(kind => ({ root, kind }))).flat();
    it.each(['guitar', 'ukulele'] as const)('uses the usual ways on %s', instrument => {
        const found = Object.fromEntries(every.map(c => [chordName(c, 0), shapeFor(c, instrument).frets.map(f => f ?? 'x').reverse().join('')]));
        const flat = Object.fromEntries(every.map(c => [chordName(c, -3), shapeFor(c, instrument).frets.map(f => f ?? 'x').reverse().join('')]));
        expect({ ...flat, ...found }).toMatchObject(usual[instrument]);
    });
    it.each(['guitar', 'ukulele'] as const)('has only notes of the chord on %s, and all but the fifth', instrument => {
        for (const chord of every) {
            const { frets, barre } = shapeFor(chord, instrument);
            const heard = new Set(frets.flatMap((f, i) => (f === null ? [] : [(instruments[instrument].tuning[i] + f) % 12])));
            const wanted = notesOf(chord);
            const label = `${chordName(chord, 0)} ${frets}`;
            expect([...heard].every(n => wanted.includes(n)), label).toBe(true);
            expect(wanted.filter((n, i) => i !== 2 && !heard.has(n)), label).toEqual([]);
            const pressed = frets.filter((f): f is number => !!f);
            expect(Math.max(...pressed, 0) - Math.min(...pressed, 99), label).toBeLessThanOrEqual(3);
            if (barre) expect(frets.every(f => f === null || f >= barre), label).toBe(true);
        }
    });
});

describe('patterns', () => {
    it.each([[4, 4], [3, 4], [2, 4], [2, 2], [5, 4], [6, 8], [9, 8], [12, 8], [3, 8], [7, 8]])('fill a bar in %i/%i and begin with a stroke down', (beats, beatType) => {
        for (const pattern of patterns) {
            const strokes = strokesOf(pattern, { beats, beatType });
            expect(strokes).toMatch(/^D[DU.]*$/);
            expect(strokes).toHaveLength((beats * 8) / beatType);
        }
    });
});

describe('chords to strum', () => {
    it('finds the chords from the notes, also within a bar', () => {
        expect(names(readStrumming(strum(piano([C, G, Am, FtoG, C])).xml)!.chords)).toEqual(['0/0 C', '1/0 G', '2/0 Am', '3/0 F', '3/2 G', '4/0 C']);
    });
    it('prefers the names printed in the file', () => {
        const name = '<harmony><root><root-step>E</root-step></root><kind>minor-ninth</kind></harmony>';
        const { xml } = strum(piano([name + C, G]));
        expect(names(readStrumming(xml)!.chords)).toEqual(['0/0 Em7']);
        expect(all(parseScore(xml).parts[1], 'harmony')).toEqual([]);
    });
    it('puts the strummed part above the melody, with bars of the same length', () => {
        const { xml } = strum(piano([bar(note('G4', 2, 1), '', 2), C, bar(rest(8), rest(8)), FtoG]));
        const { bars, parts } = parseScore(xml);
        expect(parts).toHaveLength(2);
        for (const [i, measure] of bars[0].entries()) expect(barLength(readBar(measure))).toBe(barLength(readBar(bars[1][i])));
        // Neither in the upbeat nor where the music is silent.
        expect(bars[0].map(m => all(m, 'note').filter(n => !isRest(n)).length > 0)).toEqual([false, true, false, true]);
        expect(bars[1].flatMap(m => all(m, 'note').filter(n => !isRest(n)).map(midiOf))).toEqual([67, 76, 79, 69, 71]);
        expect(readInstrument(xml)).toBe('guitar');
        expect(readInstrument(strum(piano([C]), 'ukulele').xml)).toBe('ukulele');
        expect(xml.indexOf('</work>')).toBeLessThan(xml.indexOf('<identification>'));
    });
    it('strums down on a new chord, and up only on the first strings', () => {
        const { bars } = parseScore(strum(piano([FtoG])).xml);
        const strums = readBar(bars[0][0]).voices[0].events.map(e => `${(2 * e.start) / QUARTER}${all(e.notes[0], 'up-bow').length ? 'U' : 'D'}${e.notes.length}`);
        // The usual pattern has no stroke on the third beat.
        expect(strums).toEqual(['0D6', '2D6', '3U3', '4D6', '5U3', '6D6', '7U3']);
    });
    it('suggests an easier key only if it helps', () => {
        expect(strum(piano([C, G, Am, C])).keys).toHaveLength(1);
        const hard = piano([bar(note('F5', 8, 1), note('Db3 F3 Ab3', 8, 2)), bar(note('Eb5', 8, 1), note('Ab2 C3 Eb3', 8, 2)), bar(note('Db5', 8, 1), note('Bb2 Db3 F3', 8, 2))], { fifths: -5 });
        const { keys, xml, semitones } = strum(hard, 'guitar', null);
        expect(keys).toHaveLength(2);
        expect(names(readStrumming(xml)!.chords)).toEqual(['0/0 C', '1/0 G', '2/0 Am']);
        expect(midiOf(all(parseScore(xml).parts[1], 'note')[0])).toBe(77 + semitones);
    });
    it('changes one chord and leaves the next bars alone', () => {
        const { xml } = strum(piano([C, C, C, G]));
        const { chords } = readStrumming(xml)!;
        const changed = changeChord(chords, 1, 0, QUARTER, { root: 9, kind: 'minor' });
        expect(names(changed)).toEqual(['0/0 C', '1/0 Am', '2/0 C', '3/0 G']);
        expect(names(changeChord(changed, 1, 2 * QUARTER, QUARTER, null))).toEqual(['0/0 C', '1/0 Am', '1/2 -', '2/0 C', '3/0 G']);
        expect(names(changeChord(changed, 1, 0, QUARTER))).toEqual(['0/0 C', '3/0 G']);
        expect(chordAt(changed, 1, QUARTER)?.root).toBe(9);
    });
    it('writes and reads the same chords again', () => {
        const { xml } = strum(piano([C, G, Am, FtoG]));
        const strumming = { pattern: 'beat' as const, chords: changeChord(readStrumming(xml)!.chords, 1, 2 * QUARTER, QUARTER, null) };
        const again = strumAgain(xml, 'guitar', strumming);
        expect(readStrumming(again)).toEqual(strumming);
        expect(parseScore(again).parts).toHaveLength(2);
        expect(again.match(/miscellaneous-field /g)).toHaveLength(1);
        expect(strumAgain(again, 'guitar', strumming)).toBe(again);
    });
    it('strums a whole bar in which only the left hand plays', () => {
        const { xml } = strum(piano([C, bar(rest(2), note('G2 B2 D3', 8, 2), 2), C]));
        expect(parseScore(xml).bars.map(measures => measures.map(m => barLength(readBar(m)) / QUARTER))).toEqual([[4, 4, 4], [4, 4, 4]]);
    });
    it('is no longer a piece to strum after it is arranged in another way', () => {
        const { xml } = strum(piano([C, G]));
        expect(hasStrumming(xml)).toBe(true);
        expect(hasStrumming(arrange(xml, 'guitar', 'simple', 0).xml)).toBe(false);
    });
    it('writes the chords again when the piece is now for another instrument', () => {
        const { xml } = strum(piano([C, G]));
        expect(openStrummed(xml, 'guitar')!.xml).toBe(xml);
        const { xml: other, strumming } = openStrummed(xml, 'ukulele')!;
        expect(other).toBe(strumAgain(xml, 'ukulele', strumming));
        expect(all(parseScore(other).doc.documentElement, 'frame-strings').map(s => s.textContent)).toEqual(['4', '4']);
        expect(openStrummed(piano([C, G]), 'guitar')).toBeNull();
    });
    it('still knows pieces from when the app had another name', () => {
        const xml = strum(piano([C, G]), 'ukulele').xml.replace('quavy-strumming', 'clefcatch-strumming');
        expect(names(readStrumming(xml)!.chords)).toEqual(['0/0 C', '1/0 G']);
        expect(readInstrument(xml)).toBe('ukulele');
    });
    it('keeps the key and the chords that the user has chosen', () => {
        const source = piano([C, G]);
        const strumming = { pattern: 'even' as const, chords: [{ bar: 0, at: 0, chord: { root: 0, kind: 'minor' as const } }] };
        const result = arrange(source, 'guitar', 'strum', 2, '', strumming);
        expect([result.semitones, result.strumming]).toEqual([2, strumming]);
        expect(names(readStrumming(result.xml)!.chords)).toEqual(['0/0 Dm']);
    });
    it('names the chord again after a repeat', () => {
        const start = '<barline location="left"><repeat direction="forward"/></barline>';
        const end = '<barline location="right"><repeat direction="backward"/></barline>';
        const { xml, order } = unfold(strum(piano([C, start + C, G + end])).xml);
        expect(order).toEqual([0, 1, 2, 1, 2]);
        expect(parseScore(xml).bars[0].map(m => textOf(child(all(m, 'harmony')[0], 'root')!, 'root-step'))).toEqual(['C', 'C', 'G', 'C', 'G']);
    });
});

describe('showing printed names', () => {
    const name = (step: string, kind: string, more = '') => `<harmony><root><root-step>${step}</root-step></root><kind text="${{ minor: 'm', dominant: '7' }[kind] ?? ''}">${kind}</kind>${more}</harmony>`;
    const whole = '<note><pitch><step>F</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><staff>1</staff></note>';
    const measureOf = (notes: string) => parseScore(piano([notes])).bars[0][0];
    it('leaves names alone that stand on notes', () => {
        const measure = measureOf(name('D', 'minor') + whole);
        expect(placeNames(measure)).toBe(false);
        expect(readBar(measure).voices).toHaveLength(1);
    });
    it('puts a name over a long note at its own time', () => {
        const measure = measureOf(name('D', 'minor') + whole + '<backup><duration>4</duration></backup>' + name('C', 'dominant') + '<forward><duration>4</duration></forward>');
        expect(placeNames(measure)).toBe(true);
        const { voices, extras } = readBar(measure);
        expect(extras.filter(e => (e.node as Element).tagName === 'harmony').map(e => e.at / QUARTER)).toEqual([0, 2]);
        expect(voices[1].events.map(e => [e.start / QUARTER, e.notes.every(isRest)])).toEqual([[0, true], [2, true]]);
        expect(barLength(readBar(measure)) / QUARTER).toBe(4);
    });
    it('shows the kind next to a bass, also if the file does not say how', () => {
        const measure = measureOf('<harmony><root><root-step>C</root-step></root><kind>minor-ninth</kind><bass><bass-step>E</bass-step><bass-alter>-1</bass-alter></bass></harmony>' + whole);
        placeNames(measure);
        expect(child(all(measure, 'harmony')[0], 'kind')!.getAttribute('text')).toBe('m9/Eb');
    });
    it('finds chords from the notes far from the only name', () => {
        const bars = parseScore(piano([C, C, C, C, C, name('D', 'minor') + Am, G, G, G, G, G, C])).bars;
        const text = (bar: number) => chordName(chordAt(chordsOf(bars), bar, 0)!, 0);
        expect([0, 4, 5, 6, 10, 11].map(text)).toEqual(['C', 'C', 'Dm', 'G', 'G', 'C']);
        const near = parseScore(piano([C, name('D', 'minor') + Am, G, G, G])).bars;
        expect(chordsOf(near)).toHaveLength(1);
    });
    it('finds the names of a scan in the top part of each line', () => {
        const parts = [['', name('G', 'dominant')], [name('C', 'major'), name('A', 'minor')]].map(bars => parseScore(piano(bars.map(b => b + whole))).bars[0]);
        expect(printedChords(parts).map(p => [p.bar, chordName(p.chord!, 0)])).toEqual([[0, 'C'], [1, 'G7']]);
    });
    it('knows the bars with such names in a whole piece, also after a tablature was merged', () => {
        const over = name('D', 'minor') + whole + '<backup><duration>4</duration></backup>' + name('C', 'dominant') + '<forward><duration>4</duration></forward>';
        const tab = '<backup><duration>8</duration></backup>' + whole.replace('<voice>1</voice><staff>1</staff>', '<voice>5</voice><staff>2</staff><notations><technical><string>1</string><fret>1</fret></technical></notations>');
        const clefs = '<attributes><clef number="1"><sign>G</sign></clef><clef number="2"><sign>TAB</sign></clef></attributes>';
        const { xml, named } = placeAllNames(addStrings(unfold(piano([clefs + name('D', 'minor') + whole + tab, over + tab])).xml, 'guitar'));
        expect(named).toEqual([{ part: 0, bar: 1 }]);
        expect(readBar(parseScore(xml).bars[0][1]).extras.filter(e => (e.node as Element).tagName === 'harmony').map(e => e.at / QUARTER)).toEqual([0, 2]);
        const two = (list: string[]) => `<score-partwise><part-list>${list.map(id => `<score-part id="${id}"><part-name/></score-part>`).join('')}</part-list><part id="B"><measure>${over}</measure></part><part id="A"><measure>${whole}</measure></part></score-partwise>`;
        expect(placeAllNames(unfold(two(['A', 'B'])).xml).named).toEqual([{ part: 1, bar: 0 }]);
        expect(placeAllNames(unfold(two(['A'])).xml).named).toEqual([]);
        const plain = piano([whole]);
        expect(placeAllNames(plain)).toEqual({ xml: plain, named: [] });
    });
    it('writes the bass and "no chord" so that alphaTab shows them', () => {
        const measure = measureOf(name('B', 'minor', '<bass><bass-step>F</bass-step><bass-alter>1</bass-alter></bass>') + whole.replace('8<', '4<') + name('C', 'none') + whole.replace('8<', '4<'));
        placeNames(measure);
        expect(all(measure, 'kind').map(k => k.getAttribute('text'))).toEqual(['m/F#', 'N.C.']);
        expect(all(measure, 'root')).toHaveLength(1);
    });
});

describe('a page with only words and chords', () => {
    const harmony = (root: string, kind = 'major') => `<harmony><root><root-step>${root}</root-step></root><kind text="">${kind}</kind></harmony>`;
    const strumNote = (length: number) => `<note><pitch><step>B</step><octave>4</octave></pitch><duration>${length}</duration><voice>1</voice></note>`;
    const word = (length: number, text = '') => `<note><rest/><duration>${length}</duration><voice>1</voice>${text && `<lyric number="1"><syllabic>single</syllabic><text>${text}</text></lyric>`}</note>`;
    /** As the engine writes it, in sixteenth notes. */
    const sheet = (bars: [string, string][]) => {
        const part = (id: string, which: 0 | 1) => `<part id="${id}">${bars.map((b, i) => `<measure number="${i + 1}">${i ? '' : '<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'}${b[which]}</measure>`).join('')}</part>`;
        return `<score-partwise><identification><miscellaneous><miscellaneous-field name="quavy-strumming">folk</miscellaneous-field></miscellaneous></identification><part-list><score-part id="strum"><part-name>Chords</part-name></score-part><score-part id="words"><part-name>Words</part-name></score-part></part-list>${part('strum', 0)}${part('words', 1)}</score-partwise>`;
    };
    const silent = '<note><rest/><duration>16</duration><voice>1</voice></note>';
    const song = sheet([
        [silent, word(8) + word(8, 'Oh')],
        [harmony('G') + strumNote(8) + harmony('D') + strumNote(8), word(4, 'one') + word(4, 'two') + word(8, 'three')],
        [harmony('E', 'minor') + strumNote(16), Array.from({ length: 16 }, (_, i) => word(1, `w${i}`)).join('')]
    ]);
    const wordsIn = (xml: string) => parseScore(xml).bars[1].map(m => readBar(m).voices.flatMap(v => v.events).flatMap(e => all(e.notes[0], 'text').map(t => `${e.start / QUARTER} ${t.textContent}`)));

    it.each(['guitar', 'ukulele'] as const)('gets strums and diagrams for %s', instrument => {
        const { xml, hasMelody: found, strumming } = openStrummed(song, instrument)!;
        expect(found).toBe(false);
        expect(names(strumming.chords)).toEqual(['1/0 G', '1/2 D', '2/0 Em']);
        const [strums] = parseScore(xml).bars;
        const strings = instruments[instrument].tuning.length;
        expect(all(strums[1], 'frame-strings').map(e => e.textContent)).toEqual([String(strings), String(strings)]);
        expect(readBar(strums[0]).voices.flatMap(v => v.events).every(e => e.notes.every(isRest))).toBe(true);
        expect(wordsIn(xml)[1]).toEqual(['0 one', '1 two', '2 three']);
        // The chords stay when the user changes the instrument.
        const other = instrument === 'guitar' ? 'ukulele' : 'guitar';
        expect(names(openStrummed(xml, other)!.strumming.chords)).toEqual(['1/0 G', '1/2 D', '2/0 Em']);
    });
    it('says for which instrument it is, also before it was opened', () => {
        for (const instrument of ['guitar', 'ukulele'] as const) {
            const named = nameStrums(song, instrument);
            expect(readInstrument(named)).toBe(instrument);
            expect(all(parseScore(openStrummed(named, instrument)!.xml).doc.documentElement, 'frame').length).toBeGreaterThan(0);
        }
        expect(hasStrumming(song)).toBe(true);
        expect(hasMelody(song)).toBe(false);
        expect(hasMelody(strum(piano([C, G])).xml)).toBe(true);
    });
    it.each([[3, 4, 3], [6, 8, 3], [2, 4, 2]])('changes to %i/%i', (beats, beatType, length) => {
        const xml = changeTime(song, 'guitar', { beats, beatType });
        const { bars } = parseScore(xml);
        for (const measure of bars.flat()) expect(barLength(readBar(measure)) / QUARTER).toBe(length);
        const all = wordsIn(xml);
        expect(all[1].map(w => w.split(' ')[1])).toEqual(['one', 'two', 'three']);
        // No word is lost, although there are more than places.
        expect(all[2].map(w => w.slice(w.indexOf(' ') + 1)).join(' ')).toBe(Array.from({ length: 16 }, (_, i) => `w${i}`).join(' '));
        expect(readStrumming(xml)!.chords.map(p => p.bar)).toEqual([1, 1, 2]);
        expect(names(readStrumming(changeTime(xml, 'guitar', { beats: 4, beatType: 4 }))!.chords)).toEqual(['1/0 G', '1/2 D', '2/0 Em']);
    });
    it('joins syllables with a hyphen, and goes on with a chord that had no room', () => {
        const syllable = (text: string, syllabic: string) => word(1, text).replace('single', syllabic);
        const close = ['G', 'C', 'D', 'A', 'E'].map(c => harmony(c) + strumNote(2)).join('') + strumNote(6);
        const words = Array.from({ length: 13 }, (_, i) => word(1, `w${i}`)).join('') + syllable('won', 'begin') + syllable('der', 'middle') + syllable('ful', 'end');
        const xml = changeTime(sheet([[close, words], [harmony('E') + strumNote(16), silent]]), 'guitar', { beats: 2, beatType: 4 });
        expect(wordsIn(xml)[0].at(-1)).toMatch(/w12 won-der-ful$/);
        expect(names(readStrumming(xml)!.chords)).toEqual(['0/0 G', '0/0.5 C', '0/1 D', '0/1.5 A', '1/0 E']);
    });
    it('can move to an easier key', () => {
        const hard = sheet([[harmony('B') + strumNote(16), word(16, 'la')], [harmony('E') + strumNote(8) + harmony('F') + strumNote(8), silent], [harmony('B') + strumNote(16), silent]]);
        const { xml, semitones, keys } = arrange(hard, 'guitar', 'strum', null);
        expect(keys[0].semitones).toBe(0);
        expect(semitones).not.toBe(0);
        expect(readStrumming(xml)!.chords).toHaveLength(readStrumming(hard)!.chords.length);
        expect(wordsIn(xml)[0]).toEqual(['0 la']);
        expect(() => arrange(hard, 'guitar', 'full', null)).toThrow('no notes');
    });
    it('keeps the key of the page', () => {
        const inB = sheet([[harmony('B') + strumNote(16), word(16, 'la')], [harmony('E') + strumNote(16), silent]]).replaceAll('<fifths>0<', '<fifths>5<');
        const { xml, keys, semitones } = arrange(inB, 'guitar', 'strum', null);
        expect(keys[0]).toMatchObject({ semitones: 0, fifths: 5 });
        const { fifths } = keys.find(k => k.semitones === semitones)!;
        expect(fifths).not.toBe(5);
        expect(all(parseScore(xml).doc.documentElement, 'fifths').map(e => e.textContent)).toEqual([String(fifths), String(fifths)]);
    });
    it('loses neither a second verse nor a chord in shorter bars', () => {
        const both = word(1, 'x').replace('</lyric>', '</lyric><lyric number="2"><syllabic>single</syllabic><text>second</text></lyric>');
        const close = ['G', 'C', 'D', 'A'].map(c => harmony(c) + strumNote(2)).join('') + strumNote(8);
        const full = sheet([[close, Array.from({ length: 15 }, (_, i) => word(1, `w${i}`)).join('') + both]]);
        const xml = changeTime(full, 'guitar', { beats: 2, beatType: 4 });
        expect(names(readStrumming(xml)!.chords)).toEqual(['0/0 G', '0/0.5 C', '0/1 D', '0/1.5 A']);
        expect(all(parseScore(xml).doc.documentElement, 'lyric').filter(l => l.getAttribute('number') === '2').map(l => textOf(l, 'text'))).toEqual(['second']);
    });
});
