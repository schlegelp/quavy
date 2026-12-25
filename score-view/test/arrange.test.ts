import { describe, expect, it } from 'vitest';
import { arrange } from '../src/arrange';
import { barLength, midiOf, QUARTER, readBar } from '../src/bar';
import { readInstrument } from '../src/musicxml';
import { parseScore } from '../src/score';
import { unfold } from '../src/unfold';
import { children, textOf } from '../src/xml';

const types: Record<number, string> = { 1: 'eighth', 2: 'quarter', 4: 'half', 8: 'whole' };
/** Such as "C4" or "F#3", with its length in eighth notes. Several notes make a chord. */
const play = (names: string, length: number, staff: number, more = '') =>
    names
        .split(' ')
        .map((name, i) => {
            const [, step, sign, octave] = /([A-G])([#b]?)(\d)/.exec(name)!;
            const alter = sign && `<alter>${sign === '#' ? 1 : -1}</alter>`;
            return `<note>${i ? '<chord/>' : ''}<pitch><step>${step}</step>${alter}<octave>${octave}</octave></pitch><duration>${length}</duration>${more}<voice>${staff}</voice><type>${types[length]}</type><staff>${staff}</staff></note>`;
        })
        .join('');
const back = '<backup><duration>8</duration></backup>';
const bar = (upper: string, lower: string) => upper + back + lower;
const piano = (bars: string[], fifths = 0, mode = '') =>
    `<score-partwise><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${bars
        .map((notes, i) => {
            const start = `<attributes><divisions>2</divisions><key><fifths>${fifths}</fifths>${mode && `<mode>${mode}</mode>`}</key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>`;
            return `<measure number="${i + 1}">${i ? '' : start}${notes}</measure>`;
        })
        .join('')}</part></score-partwise>`;

/** Each voice as "start:pitches", in eighth notes and MIDI numbers. */
function read(xml: string, at = 0) {
    const measure = parseScore(xml).bars[0][at];
    const voices = readBar(measure).voices.map(v => v.events.filter(e => e.notes.some(n => midiOf(n) !== null)).map(e => `${(2 * e.start) / QUARTER}:${e.notes.map(midiOf).join('+')}`));
    return { voices, length: (2 * barLength(readBar(measure))) / QUARTER, measure };
}

const melody = play('E5', 2, 1) + play('D5', 2, 1) + play('C5', 4, 1);
const broken = ['C3', 'G3', 'E3', 'G3', 'C3', 'G3', 'E3', 'G3'].map(n => play(n, 1, 2)).join('');

describe('arranging for guitar', () => {
    it('keeps the melody and single bass notes in the simple version', () => {
        const { xml } = arrange(piano([bar(melody, broken)]), 'guitar', 'simple', null);
        const { voices, length } = read(xml);
        // An octave lower than on the piano, which looks the same on paper. The bass would be too low there, so it stays.
        expect(voices).toEqual([['0:64', '2:62', '4:60'], ['0:48', '4:48']]);
        expect(length).toBe(8);
    });
    it('keeps broken chords in the full version, in their shape', () => {
        const { voices } = read(arrange(piano([bar(melody, broken)]), 'guitar', 'full', null).xml);
        expect(voices[1]).toEqual(['0:48', '1:55', '2:52', '3:55', '4:48', '5:55', '6:52', '7:55']);
    });
    it('leaves out what one hand cannot hold, but never the melody', () => {
        const thick = bar(play('C4 D4 E4 F4 G4 A4 C5', 8, 1), play('C2 C3 E3 G3', 8, 2));
        const { voices } = read(arrange(piano([thick]), 'guitar', 'full', 0).xml);
        const notes = voices.flatMap(v => v.flatMap(e => e.split(':')[1].split('+').map(Number)));
        expect(notes.length).toBeLessThanOrEqual(6);
        expect(Math.max(...notes) % 12).toBe(0);
        expect(Math.min(...notes) % 12).toBe(0);
        expect(Math.min(...notes)).toBeGreaterThanOrEqual(40);
    });
    it('writes one staff for guitar, without the signs for a piano', () => {
        const { xml } = arrange(piano([`<direction><direction-type><pedal type="start"/></direction-type><staff>2</staff></direction>${bar(melody, broken)}`]), 'guitar', 'full', null);
        expect(readInstrument(xml)).toBe('guitar');
        const { measure } = read(xml);
        const [attributes] = children(measure, 'attributes');
        expect(children(attributes, 'staves')).toEqual([]);
        expect(children(attributes, 'clef').map(c => [textOf(c, 'sign'), textOf(c, 'clef-octave-change')])).toEqual([['G', '-1']]);
        expect(xml).not.toMatch(/<pedal|<staff>|number="2"/);
    });
    it('suggests an easier key, and spells the notes right in it', () => {
        // E flat major has hardly any open strings.
        const flat = bar(play('G4 Bb4 Eb5', 4, 1) + play('Ab4 D5', 4, 1), play('Eb2 Eb3', 4, 2) + play('Bb2 F3', 4, 2));
        const end = bar(play('G4 Bb4 Eb5', 8, 1), play('Eb2 Eb3', 8, 2));
        const source = piano([flat, flat, end], -3, 'major');
        const { keys, semitones, xml } = arrange(source, 'guitar', 'full', null);
        expect(keys.map(k => k.name)[0]).toBe('E♭ major');
        expect(keys).toHaveLength(2);
        expect(semitones).toBe(keys[1].semitones);
        expect(keys[1].name).toMatch(/^[CGDAE] major$/);
        const altered = [...xml.matchAll(/<alter>(-?\d)<\/alter>/g)].map(m => Number(m[1]));
        expect(altered.every(a => a === 1)).toBe(true);
        // The original key can still be chosen, whatever its octave.
        const kept = arrange(source, 'guitar', 'simple', keys[0].semitones);
        expect(Math.abs(kept.semitones % 12)).toBe(0);
        expect(kept.xml).toContain('<fifths>-3</fifths>');
    });
    it('does not suggest another key when the piece is in a good one', () => {
        expect(arrange(piano([bar(melody, broken)]), 'guitar', 'full', null).keys).toEqual([{ semitones: expect.any(Number), name: 'C major' }]);
    });
    it('gives a tied note the same pitch as before, also in the next bar', () => {
        const tie = (type: string) => `<tie type="${type}"/>`;
        const bars = [bar(play('E5', 8, 1, tie('start')), broken), bar(play('E5', 8, 1, tie('stop')), play('C3', 8, 2))];
        const { xml } = arrange(piano(bars), 'guitar', 'full', null);
        expect(read(xml, 0).voices[0]).toEqual(read(xml, 1).voices[0]);
    });
    it('plays the left hand alone where the melody rests', () => {
        const rest = '<note><rest/><duration>8</duration><voice>1</voice><type>whole</type><staff>1</staff></note>';
        const { voices, length } = read(arrange(piano([bar(rest, broken)]), 'guitar', 'simple', null).xml);
        expect(voices.flat()).toHaveLength(8);
        expect(length).toBe(8);
    });
    it('keeps beams in 6/8 when notes are left out', () => {
        // The third note is far above the melody and has to go.
        const low = ['C3', 'G3', 'E6', 'C3', 'E3', 'G3'].map(n => play(n, 1, 2)).join('');
        const source = piano([play('E4', 4, 1) + play('E4', 2, 1) + '<backup><duration>6</duration></backup>' + low]).replace('<beats>4</beats><beat-type>4</beat-type>', '<beats>6</beats><beat-type>8</beat-type>');
        const { measure } = read(arrange(source, 'guitar', 'full', null).xml);
        const lower = readBar(measure).voices[1].events.filter(e => e.notes.length);
        expect(lower.map(e => textOf(e.notes[0], 'beam'))).toEqual(['begin', 'end', 'begin', 'continue', 'end']);
    });
    it('moves the key and the notes of instruments that sound lower than written', () => {
        // For clarinet in B flat: written in D, it sounds in C.
        const source = piano([`<harmony><root><root-step>D</root-step></root><kind>major</kind></harmony>${bar(play('D5', 8, 1), play('A3', 8, 2))}`], 2, 'major').replace('</clef></attributes>', '</clef><transpose><chromatic>-2</chromatic></transpose></attributes>');
        const { xml, keys } = arrange(source, 'guitar', 'full', null);
        expect(keys[0].name).toBe('C major');
        expect(xml).toContain('<root><root-step>C</root-step></root>');
        expect(read(xml).voices.flat().map(e => Number(e.split(':')[1]) % 12)).toEqual([0, 7]);
        expect(xml).not.toContain('<alter>');
    });
    it('copes with a left hand that has only grace notes', () => {
        const grace = '<note><grace/><pitch><step>C</step><octave>3</octave></pitch><voice>2</voice><type>eighth</type><staff>2</staff></note>';
        expect(read(arrange(piano([bar(melody, grace)]), 'guitar', 'simple', null).xml).length).toBe(8);
    });
    it('keeps the same sign at another time, but not twice at the same time', () => {
        const sign = (staff: number) => `<direction><direction-type><dynamics><sf/></dynamics></direction-type><staff>${staff}</staff></direction>`;
        const upper = sign(1) + play('E5', 4, 1) + sign(1) + play('C5', 4, 1);
        const { xml } = arrange(piano([bar(upper, sign(2) + play('C3', 8, 2))]), 'guitar', 'full', null);
        expect(xml.match(/<sf\/>/g)).toHaveLength(2);
    });
    it('gives the melody to the piano while a singer rests', () => {
        const voice = (notes: string) => piano(['', '']).replace(/<measure[\s\S]*<\/measure>/, notes);
        const first = `<measure number="1"><attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><note><rest measure="yes"/><duration>8</duration></note></measure>`;
        const second = `<measure number="2">${play('G5', 8, 1)}</measure>`;
        const song = piano([bar(melody, broken), bar(melody, broken)])
            .replace('P1"><part-name>Piano</part-name></score-part>', 'P1"><part-name>Voice</part-name></score-part><score-part id="P2"><part-name>Piano</part-name></score-part>')
            .replace('<part id="P1">', `${/<part id="P1">[\s\S]*<\/part>/.exec(voice(first + second))![0]}<part id="P2">`);
        const { xml } = arrange(song, 'guitar', 'simple', null);
        const names = (at: number) => read(xml, at).voices[0].map(e => Number(e.split(':')[1]) % 12);
        expect(names(0)).toEqual([4, 2, 0]);
        expect(names(1)).toEqual([7]);
    });
    it('does not shorten a tied note to the length of the bass', () => {
        const inner = back + play('C4', 8, 1, '<tie type="start"/>').replace('<voice>1</voice>', '<voice>3</voice>');
        const { voices, measure } = read(arrange(piano([bar(play('E5', 4, 1) + play('E5', 4, 1), broken) + inner]), 'guitar', 'full', 0).xml);
        const tied = readBar(measure).voices.flatMap(v => v.events).filter(e => e.notes.some(n => children(n, 'tie').length));
        expect(tied.every(e => e.length === 4 * QUARTER)).toBe(true);
        expect(voices[1]).toHaveLength(8);
    });
    it('keeps triplets where the left hand plays alone', () => {
        const triplet = (name: string) => play(name, 2, 2).replace('<type>quarter</type>', '<type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>');
        const source = piano([['C3', 'E3', 'G3', 'C3', 'E3', 'G3', 'C3', 'E3', 'G3', 'C3', 'E3', 'G3'].map(triplet).join('')]).replace('<divisions>2', '<divisions>6');
        const { measure, length } = read(arrange(source, 'guitar', 'simple', null).xml);
        const events = readBar(measure).voices.flatMap(v => v.events);
        expect(events.map(e => textOf(e.notes[0], 'type'))).toEqual(Array(12).fill('eighth'));
        expect(length).toBeCloseTo(8);
    });
    it('keeps the words when their note is left out', () => {
        const words = play('E4 C5', 8, 1).replace('</staff></note>', '</staff><lyric><text>Lord</text></lyric></note>');
        expect(arrange(piano([bar(words, play('C3', 8, 2))]), 'guitar', 'simple', null).xml).toContain('<text>Lord</text>');
    });
    it('keeps repeats and speeds that only another part has', () => {
        const two = piano([bar(melody, broken)]);
        const other = `<part id="P2"><measure number="1"><attributes><divisions>2</divisions></attributes><direction><direction-type><words>Lento</words></direction-type><sound tempo="50"/></direction>${play('C4', 8, 1)}<barline location="right"><repeat direction="backward"/></barline></measure></part>`;
        const source = two.replace('</part>', `</part>${other}`).replace('</part-list>', '<score-part id="P2"><part-name>Flute</part-name></score-part></part-list>');
        const { xml } = arrange(source, 'guitar', 'full', null);
        expect(xml).toContain('<repeat direction="backward"/>');
        expect(xml).toContain('tempo="50"');
        expect(xml.match(/<part /g)).toHaveLength(1);
    });
    it('tells the speed that the original would have', () => {
        const source = piano([bar(melody, broken)]);
        const { tempo } = arrange(source, 'guitar', 'simple', null, 'Allegro');
        expect(tempo).toBe(unfold(source, 'Allegro').tempo);
    });
    it('keeps a melody that begins in the left hand', () => {
        const low = play('C3', 8, 2).replace('<voice>2</voice>', '<voice>5</voice>');
        const line = ['E4', 'F4', 'G4', 'A4'].map(n => play(n, 2, 2).replace('<voice>2</voice>', '<voice>6</voice>')).join('');
        const { voices } = read(arrange(piano([low + back + line]), 'guitar', 'simple', null).xml);
        expect(voices.map(v => v.length)).toEqual([4, 1]);
    });
    it('goes on with another voice of the right hand where the melody rests', () => {
        const rest = '<note><rest/><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>';
        const second = '<forward><duration>4</duration></forward>' + play('A4', 4, 1).replace('<voice>1</voice>', '<voice>3</voice>');
        const { voices } = read(arrange(piano([play('E5', 4, 1) + rest + back + second + back + play('C3', 8, 2)]), 'guitar', 'simple', null).xml);
        expect(voices[0].map(e => e.split(':')[0])).toEqual(['0', '4']);
    });
    it('reads files without units', () => {
        const source = piano([bar(play('E5', 4, 1), play('C3', 4, 2)).replace('<duration>8', '<duration>4')]).replace('<divisions>2</divisions>', '');
        expect(read(arrange(source, 'guitar', 'full', null).xml).length).toBe(8);
    });
    it('arranges for ukulele, within its small range', () => {
        const { xml } = arrange(piano([bar(melody, broken)]), 'ukulele', 'full', null);
        expect(readInstrument(xml)).toBe('ukulele');
        const { voices, measure } = read(xml);
        expect(textOf(children(measure, 'attributes').flatMap(a => children(a, 'clef'))[0], 'clef-octave-change')).toBe('');
        // The lowest string is a C4.
        expect(voices[0]).toEqual(['0:76', '2:74', '4:72']);
        const low = voices[1].flatMap(e => e.split(':')[1].split('+').map(Number));
        expect(Math.min(...low)).toBeGreaterThanOrEqual(60);
        expect(Math.max(...low)).toBeLessThan(76);
    });
    it('does not move the left hand above the melody while that is silent', () => {
        const rest = '<note><rest/><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>';
        const low = ['A2', 'E3', 'A3', 'C4', 'A2', 'E3', 'A3', 'C4'].map(n => play(n, 1, 2)).join('');
        const { voices } = read(arrange(piano([bar(play('A4', 4, 1) + rest, low)]), 'ukulele', 'full', 0).xml);
        expect(Math.max(...voices.flat().flatMap(e => e.split(':')[1].split('+').map(Number)))).toBe(69);
    });
    it('shows the speed mark of a scan', () => {
        expect(arrange(piano([bar(melody, broken)]), 'guitar', 'simple', null, 'Andante').xml).toContain('<words>Andante</words>');
    });
    it('says so when there is nothing to arrange', () => {
        expect(() => arrange(piano(['']), 'guitar', 'full', null)).toThrow('no notes');
    });
});
