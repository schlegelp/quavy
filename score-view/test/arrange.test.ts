import { describe, expect, it } from 'vitest';
import { arrange } from '../src/arrange';
import { barLength, midiOf, QUARTER, readBar } from '../src/bar';
import { readInstrument } from '../src/musicxml';
import { parseScore } from '../src/score';
import { fifthsIn, statesIn } from '../src/signs';
import { readStrumming } from '../src/strum';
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

describe('arranging guitar music for ukulele', () => {
    /** One staff, as it is usually printed. Each bar is a list of voices. */
    const guitar = (bars: string[][], clef = '<sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change>') =>
        `<score-partwise><part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list><part id="P1">${bars
            .map((voices, i) => {
                const start = `<attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef>${clef}</clef></attributes>`;
                return `<measure number="${i + 1}">${i ? '' : start}${voices.join(back)}</measure>`;
            })
            .join('')}</part></score-partwise>`;
    const eighths = (names: string, voice = 1) => names.split(' ').map(n => play(n, 1, voice)).join('').replace(/<staff>\d<\/staff>/g, '');
    const toUkulele = (source: string, version: 'simple' | 'full' | 'strum', semitones: number | null = null) => arrange(source, 'ukulele', version, semitones, '', undefined, 'guitar');
    const numbers = (events: string[]) => events.map(e => Number(e.split(':')[1]));

    it('takes the notes as they sound, whether the file says it or not', () => {
        const tune = (octave: number) => [eighths(`E${octave} D${octave} C${octave} D${octave} E${octave} F${octave} G${octave} E${octave}`)];
        const marked = toUkulele(guitar([tune(4)]), 'full');
        const plain = toUkulele(guitar([tune(5)], '<sign>G</sign><line>2</line>'), 'full');
        expect(plain.semitones).toBe(marked.semitones);
        expect(read(plain.xml).voices).toEqual(read(marked.xml).voices);
    });
    it('moves the piece where it lies well, also if its key is an easy one', () => {
        // As it is, half of this tune is below a ukulele. An octave higher it is far up the neck.
        const { keys, semitones } = toUkulele(guitar([[eighths('A3 B3 C4 D4 E4 F4 G4 A4')], [eighths('B4 A4 G4 F4 G4 A4 G4 F4')], [eighths('E4 D4 C4 B3 A3 B3 C4 C4')]]), 'full');
        expect(keys).toHaveLength(2);
        expect(semitones).toBeGreaterThan(0);
        expect(semitones).toBeLessThan(12);
    });
    const picking = Array.from({ length: 3 }, () => [eighths('A2 E3 A3 C4 E4 C4 A3 E3')]);
    it('never lifts notes of broken chords above the melody', () => {
        const { xml, semitones } = toUkulele(guitar(picking), 'full');
        const played = numbers(read(xml, 1).voices[0]);
        // The E4 is the melody.
        expect(played[4]).toBe(64 + semitones);
        expect(Math.max(...played)).toBe(played[4]);
        // No gaps in the picking.
        expect(played).toHaveLength(8);
        expect(Math.min(...played)).toBeGreaterThanOrEqual(60);
    });
    it('finds the melody among broken chords for the simple version', () => {
        const bars = ['C3 G3 E4 G3 C3 G3 F4 G3', 'C3 G3 G4 G3 C3 G3 F4 G3', 'C3 G3 E4 G3 C3 G3 D4 G3'].map(b => [eighths(b)]);
        const { xml, semitones } = toUkulele(guitar(bars), 'simple');
        const { voices, length } = read(xml, 1);
        expect(voices[0].map(e => e.split(':')[0])).toEqual(['2', '6']);
        expect(numbers(voices[0]).map(n => n - semitones)).toEqual([67, 65]);
        expect(length).toBe(8);
    });
    it('takes a tune with leaps for a tune', () => {
        const bars = ['C4 D4 E4 C4 F4 E4 D4 C4', 'G4 E4 C4 D4 E4 D4 C4 D4', 'E4 F4 G4 E4 F4 D4 C4 C4'].map(b => [eighths(b)]);
        for (const [i, bar] of bars.entries()) expect(read(toUkulele(guitar(bars), 'simple').xml, i).voices[0], bar[0]).toHaveLength(8);
    });
    it('keeps broken chords next to a long bass', () => {
        const long = play('E2', 8, 2).replace(/<staff>\d<\/staff>/, '');
        const { voices } = read(toUkulele(guitar([[eighths('E4 G3 B3 G3 E4 G3 B3 G3'), long]]), 'full', 5).xml);
        expect(new Set(voices.flat().map(e => e.split(':')[0])).size).toBe(8);
    });
    it('counts notes once that a file also has as tablature', () => {
        const clefs = '<sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef><clef number="2"><sign>TAB</sign><line>5</line>';
        const both = (names: string) => names.split(' ').map(n => play(n, 1, 1)).join('') + back + names.split(' ').map(n => play(n, 1, 2)).join('');
        const tune = 'E4 D4 C4 D4 E4 F4 G4 E4';
        const source = guitar([[both(tune)]], clefs).replace('<clef>', '<staves>2</staves><clef number="1">');
        expect(read(toUkulele(source, 'full', 0).xml).voices).toEqual(read(toUkulele(guitar([[eighths(tune)]]), 'full', 0).xml).voices);
    });
    it('keeps the chords and the melody of a piece to strum', () => {
        const { xml } = arrange(piano([bar(melody, play('C3 E3 G3', 8, 2)), bar(melody, play('G2 B2 D3', 8, 2))]), 'guitar', 'strum', 0);
        const again = toUkulele(xml, 'strum', 0);
        expect(readInstrument(again.xml)).toBe('ukulele');
        expect(readStrumming(again.xml)).toEqual(readStrumming(xml));
        const tune = (source: string) => readBar(parseScore(source).bars[1][0]).voices.map(v => v.events.map(e => e.notes.map(midiOf)));
        expect(tune(again.xml)).toEqual(tune(xml));
    });
    it('does not take a sung melody with leaps for broken chords', () => {
        const leaps = ['C4', 'E4', 'G4', 'E4', 'C4', 'E4', 'G4', 'E4'].map(n => play(n, 1, 1)).join('');
        const { xml } = arrange(piano(Array.from({ length: 3 }, () => bar(leaps, play('C3 E3 G3', 8, 2)))), 'guitar', 'strum', 0);
        expect(readBar(parseScore(toUkulele(xml, 'strum', 0).xml).bars[1][1]).voices[0].events).toHaveLength(8);
    });
    /** The upper voice of a bar as "start:pitch", with lengths in eighths. Rests are "-". */
    const upper = (xml: string, at: number, part = 0) =>
        readBar(parseScore(xml).bars[part][at]).voices[0].events.filter(e => e.notes.length).map(e => `${midiOf(e.notes[0]) ?? '-'}/${+((2 * e.length) / QUARTER).toFixed(2)}`);
    const picked = 'C3 G3 E4 G3 C3 G3 F4 G3';

    it('never leaves a bar without its melody', () => {
        const source = guitar([[eighths(picked)], [eighths('E4 B3 G3 D3 B2 G2 E2 D2')], [eighths('G4 G3 E4 G3 C3 G3 F4 G3')]]);
        for (const version of ['simple', 'strum'] as const) expect(upper(toUkulele(source, version, 0).xml, 1, version === 'strum' ? 1 : 0).some(e => !e.startsWith('-')), version).toBe(true);
    });
    it('keeps the bass that is plucked together with the melody', () => {
        const chord = (names: string) => play(names, 1, 1).replace(/<staff>\d<\/staff>/g, '');
        const bars = Array.from({ length: 3 }, () => [chord('C3 E4') + eighths('G3 C4 G3') + chord('F2 F4') + eighths('A3 C4 A3')]);
        const { xml, semitones } = toUkulele(guitar(bars), 'simple');
        const { voices } = read(xml, 1);
        expect(numbers(voices[1]).slice(0, 1).map(n => (n - semitones) % 12)).toEqual([0]);
        expect(voices[1].find(e => e.startsWith('4:'))).toBeDefined();
        expect((numbers([voices[1].find(e => e.startsWith('4:'))!])[0] - semitones) % 12).toBe(5);
    });
    it('gives a tied note the same pitch, also when another one takes its place', () => {
        const tied = eighths('B2 E4') + eighths('B2').replace('<voice>', '<tie type="start"/><voice>') + eighths('B2').replace('<voice>', '<tie type="stop"/><voice>') + eighths('E4 B2 E4 B2');
        const { xml } = toUkulele(guitar([[eighths('B2 E4 B2 E4 B2 E4 B2 E4')], [tied], [eighths('B2 E4 B2 E4 B2 E4 B2 E4')]]), 'full', 0);
        const played = numbers(read(xml, 1).voices[0]);
        expect(played[3]).toBe(played[2]);
        expect(Math.min(...played)).toBeGreaterThanOrEqual(60);
    });
    it('leaves out grace notes with the note they belong to', () => {
        const grace = '<note><grace/><pitch><step>A</step><octave>3</octave></pitch><voice>1</voice><type>eighth</type></note>';
        const bars = Array.from({ length: 3 }, () => [eighths('C3') + grace + eighths('G3 E4') + grace + eighths('G3 C3 G3 F4 G3')]);
        const { xml } = toUkulele(guitar(bars), 'simple', 0);
        expect(xml).not.toContain('<grace');
        expect(upper(xml, 1)).toEqual(['-/2', '76/4', '77/2']);
    });
    it('keeps the rhythm of triplets', () => {
        const triplet = (names: string) =>
            names.split(' ').map(n => eighths(n).replace('<duration>1', '<duration>2').replace('</type>', '</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>')).join('');
        const bars = Array.from({ length: 3 }, () => [triplet('C3 G3 E4 C3 G3 F4 C3 G3 E4 C3 G3 D4')]);
        const { xml } = toUkulele(guitar(bars).replace('<divisions>2', '<divisions>6'), 'strum', 0);
        expect(upper(xml, 1, 1)).toEqual(['64', '65', '64', '62'].flatMap(n => ['-/0.67', '-/0.67', `${n}/0.67`]));
    });
    it('keeps both halves of a tied melody note', () => {
        const last = eighths('E4').replace('<voice>', '<tie type="start"/><voice>') + eighths('E4').replace('<voice>', '<tie type="stop"/><voice>');
        const { xml } = toUkulele(guitar([[eighths(picked)], [eighths('C3 G3 E4 G3 C3 G3') + last], [eighths(picked)]]), 'simple', 0);
        expect(upper(xml, 1).slice(-2)).toEqual(['76/1', '76/1']);
    });
    it('drops slurs that have lost an end', () => {
        const slurred = (name: string, type: string) => eighths(name).replace('</note>', `<notations><slur type="${type}"/></notations></note>`);
        const bars = Array.from({ length: 3 }, () => [eighths('C3 G3') + slurred('E4', 'start') + slurred('G3', 'stop') + eighths('C3 G3 F4 G3')]);
        expect(toUkulele(guitar(bars), 'simple').xml).not.toContain('<slur');
        expect(toUkulele(guitar(bars), 'full').xml.match(/<slur/g)).toHaveLength(6);
    });
    it('keeps signs that are only written above the tablature', () => {
        const tune = 'E4 D4 C4 D4 E4 F4 G4 E4';
        const signs = '<direction><direction-type><words>D.C. al Fine</words></direction-type><sound dacapo="yes" tempo="60"/></direction><harmony><root><root-step>A</root-step></root><kind>minor</kind></harmony>';
        const tab = guitar([[signs + eighths(tune)]], '<sign>TAB</sign><line>5</line>').replaceAll('P1', 'P0');
        const [, entry, part] = /<score-part ([\s\S]*?<\/score-part>)[\s\S]*?(<part id[\s\S]*<\/part>)/.exec(tab)!;
        const source = guitar([[eighths(tune)]]).replace('<part-list>', `<part-list><score-part ${entry}`).replace('<part id="P1">', `${part}<part id="P1">`);
        const { xml } = toUkulele(source, 'full', 0);
        expect(xml).toContain('dacapo="yes"');
        expect(xml).toContain('tempo="60"');
        expect(xml).toContain('<kind>minor</kind>');
        expect(read(xml).voices).toEqual(read(toUkulele(guitar([[eighths(tune)]]), 'full', 0).xml).voices);
    });
    it('reads a key that is written for each staff', () => {
        const source = guitar([[eighths('C4 D4 E4 F4 G4 F4 E4 C4')]]).replace('<key><fifths>0', '<key number="1"><mode>minor</mode><fifths>-3');
        expect(toUkulele(source, 'full').keys[0].name).toBe('C minor');
    });
    it('keeps the bass when a sign belongs to the tablature on a second staff', () => {
        const half = (names: string, voice: number) => names.split(' ').map(n => play(n, 4, 1).replace('<voice>1', `<voice>${voice}`)).join('');
        const bars = Array.from({ length: 2 }, () => [play('E4', 8, 1), half('C3 G2', 2)]);
        const { voices } = read(toUkulele(guitar(bars), 'simple', 0).xml);
        expect(voices).toHaveLength(2);
        const sign = '<direction><direction-type><words>slowly</words></direction-type><staff>2</staff><sound tempo="60"/></direction>';
        expect(read(toUkulele(guitar([[sign + bars[0][0], bars[0][1]], bars[1]]), 'simple', 0).xml).voices).toEqual(voices);
    });
    it('leaves signs where they are when the melody gets longer notes', () => {
        const name = '<harmony><root><root-step>F</root-step></root><kind>major</kind></harmony>';
        const bars = Array.from({ length: 3 }, () => [eighths('C3 G3 E4 G3') + name + eighths('C3 G3 F4 G3')]);
        const { extras } = readBar(read(toUkulele(guitar(bars), 'simple', 0).xml, 1).measure);
        expect(extras.filter(e => (e.node as Element).tagName === 'harmony').map(e => e.at / QUARTER)).toEqual([2]);
    });
    it('keeps repeats and speed marks that are only written in the tablature', () => {
        const tune = eighths('E4 D4 C4 D4 E4 F4 G4 E4');
        const line = (more: string) => `<barline location="right"><bar-style>light-heavy</bar-style>${more}</barline>`;
        const mark = '<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>60</per-minute></metronome></direction-type></direction>';
        const tab = guitar([[mark + tune + line('<repeat direction="backward"/>')]], '<sign>TAB</sign><line>5</line>').replaceAll('P1', 'P0');
        const [, entry, part] = /<score-part ([\s\S]*?<\/score-part>)[\s\S]*?(<part id[\s\S]*<\/part>)/.exec(tab)!;
        const source = guitar([[tune + line('')]]).replace('<part-list>', `<part-list><score-part ${entry}`).replace('<part id="P1">', `${part}<part id="P1">`);
        const { xml } = toUkulele(source, 'full', 0);
        expect(xml.match(/<repeat/g)).toHaveLength(1);
        expect(xml.match(/<barline/g)).toHaveLength(1);
        expect(xml).toContain('<per-minute>60');
    });
    it('finds a place for the lowest bass notes, also when the piece moves down', () => {
        const half = (names: string) => names.split(' ').map(n => play(n, 4, 1).replace('<voice>1', '<voice>2')).join('');
        // In B flat major, F major is easier. E2 is the lowest string.
        const source = guitar([[eighths('Bb4 C5 D5 Eb5 F5 Eb5 D5 C5'), half('Bb3 F3')], [play('Bb5', 8, 1), half('E2 E2')]]).replace('<fifths>0', '<fifths>-2');
        const { xml, semitones } = toUkulele(source, 'full', -5);
        expect(semitones).toBe(-5);
        expect(numbers(read(xml, 1).voices[1])).toHaveLength(2);
    });
    it('keeps melody and bass of either guitar while the other one rests', () => {
        const half = (names: string) => names.split(' ').map(n => play(n, 4, 1).replace('<voice>1', '<voice>2')).join('');
        const music = [play('E4', 8, 1), half('C3 G2')];
        const rest = ['<note><rest measure="yes"/><duration>8</duration><voice>1</voice></note>'];
        const alone = read(toUkulele(guitar([music]), 'simple', 0).xml).voices;
        const two = (a: string[][], b: string[][]) => {
            const [, part] = /(<part id[\s\S]*<\/part>)/.exec(guitar(b))!;
            return guitar(a).replace('</part-list>', '<score-part id="P2"><part-name>Guitar 2</part-name></score-part></part-list>').replace('</score-partwise>', `${part.replace('P1', 'P2')}</score-partwise>`);
        };
        const { xml } = toUkulele(two([music, rest], [rest, music]), 'simple', 0);
        expect(alone).toHaveLength(2);
        expect(read(xml, 0).voices).toEqual(alone);
        expect(read(xml, 1).voices).toEqual(alone);
    });
    it('drops slides that have lost an end', () => {
        const slide = (name: string, type: string) => eighths(name).replace('</note>', `<notations><slide type="${type}" number="1"/></notations></note>`);
        const bars = Array.from({ length: 3 }, () => [eighths('C3 G3') + slide('E4', 'start') + slide('G3', 'stop') + eighths('C3') + slide('G3', 'start') + slide('F4', 'stop') + eighths('G3')]);
        expect(toUkulele(guitar(bars), 'simple').xml).not.toContain('<slide');
        expect(toUkulele(guitar(bars), 'full').xml.match(/<slide/g)).toHaveLength(12);
    });
    it('keeps tied notes together across a bar line', () => {
        const tie = (name: string, type: string) => eighths(name).replace('<voice>', `<tie type="${type}"/><voice>`);
        const tune = eighths('E4 D4 E4 F4 E4 D4 E4 F4');
        const bars = [[tune], [tune], [eighths('E4 D4 E4 F4 E4 D4 E4') + tie('E4', 'start')], [tie('E4', 'stop') + eighths('G4 G3 C3 G4 G3 C3 G3')], [eighths('E4 G3 C3 G3 F4 G3 C3 G3')]];
        const { xml } = toUkulele(guitar(bars), 'simple', 0);
        expect(xml.match(/<tie type="start"/g)).toHaveLength(1);
        expect(xml.match(/<tie type="stop"/g)).toHaveLength(1);
    });
    it('lets the latest key count, whether it has a number or not', () => {
        const key = (fifths: number, number = '') => `<attributes><key${number}><fifths>${fifths}</fifths></key></attributes>`;
        const states = statesIn(parseScore(guitar([['C4 E4'].map(n => play(n, 8, 1)), [key(1, ' number="1"') + key(1, ' number="2"')], [key(-2)], [key(3, ' number="1"')]])).bars[0]);
        expect(states.map(fifthsIn)).toEqual([0, 1, -2, 3]);
        expect(states[2].has('key#2')).toBe(false);
    });
});
