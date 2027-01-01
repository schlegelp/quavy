import * as alphaTab from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { findPositions } from '../src/fingering';
import { arrange } from '../src/arrange';
import { addStrings, setInstrument, setStringSound, setStrumming } from '../src/strings';
import { unfold } from '../src/unfold';

const guitar = [64, 59, 55, 50, 45, 40];
const ukulele = [69, 64, 60, 67];
/** Written as string/fret, such as 5/3. */
const played = (groups: number[][], tuning = guitar) => findPositions(groups, tuning).map(g => g.map(p => (p ? `${p.string}/${p.fret}` : '-')).join(' '));

describe('finding strings and frets', () => {
    it('plays a scale in the first position', () => {
        expect(played([48, 50, 52, 53, 55, 57, 59, 60].map(n => [n]))).toEqual(['5/3', '4/0', '4/2', '4/3', '3/0', '3/2', '2/0', '2/1']);
        expect(played([60, 62, 64, 65, 67, 69, 71, 72].map(n => [n]), ukulele)).toEqual(['3/0', '3/2', '2/0', '2/1', expect.stringMatching('2/3|4/0'), '1/0', '1/2', '1/3']);
    });
    it('finds the usual shapes of open chords', () => {
        expect(played([[48, 52, 55, 60, 64]])).toEqual(['5/3 4/2 3/0 2/1 1/0']); // C
        expect(played([[40, 47, 52, 56, 59, 64]])).toEqual(['6/0 5/2 4/2 3/1 2/0 1/0']); // E
        expect(played([[67, 60, 64, 72]], ukulele)).toEqual(['4/0 3/0 2/0 1/3']); // C
    });
    it('stays in a high position instead of jumping back', () => {
        const high = played([[76], [74], [72], [71], [72], [74], [76]]);
        const frets = high.map(p => Number(p.split('/')[1]));
        expect(Math.max(...frets) - Math.min(...frets)).toBeLessThanOrEqual(5);
    });
    it('lets a long note sound while others are played', () => {
        // A low G, a B flat and a D. If the G goes on, the B flat needs another string.
        const at = (end: number) => findPositions([[43], [46], [50]], guitar, [], [{ start: 0, ends: [end] }, { start: 1, ends: [2] }, { start: 2, ends: [3] }]).map(([p]) => `${p!.string}/${p!.fret}`);
        expect(at(1)).toEqual(['6/3', '6/6', '4/0']);
        expect(at(3)).toEqual(['6/3', '5/1', '4/0']);
    });
    it('never uses a string twice, and leaves out what cannot be played', () => {
        expect(played([[36]])).toEqual(['-']);
        expect(played([[40, 41]])).toEqual([expect.stringContaining('-')]);
        expect(played([])).toEqual([]);
        const [chord] = played([[45, 52, 57, 60, 64]]);
        expect(new Set(chord.split(' ').map(p => p[0])).size).toBe(5);
    });
});

const note = (step: string, octave: number, more = '', staff = 1) => `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><voice>${staff}</voice>${more}<staff>${staff}</staff></note>`;
const tab = (string: number, fret: number) => `<notations><technical><string>${string}</string><fret>${fret}</fret></technical></notations>`;
const score = (attributes: string, notes: string) =>
    `<score-partwise><part-list><score-part id="P1"><part-name>G</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>${attributes}</attributes>${notes}</measure></part></score-partwise>`;
const clef = (sign: string, more = '', number = 1) => `<clef number="${number}"><sign>${sign}</sign><line>2</line>${more}</clef>`;

function load(xml: string, instrument: 'guitar' | 'ukulele' = 'guitar', staves?: 'both' | 'notes' | 'tablature') {
    const loaded = alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(addStrings(unfold(xml).xml, instrument)), new alphaTab.Settings());
    setInstrument(loaded, instrument, staves);
    return { loaded, staff: loaded.tracks[0].staves[0], notes: loaded.tracks[0].staves.flatMap(s => s.bars.flatMap(b => b.voices.flatMap(v => v.beats.flatMap(beat => beat.notes)))) };
}
const scale = note('C', 4) + note('E', 4) + note('G', 4) + note('C', 5);

describe('preparing a score for strings', () => {
    it('sounds an octave lower on the guitar, but looks the same', () => {
        const { notes, staff } = load(score(clef('G'), scale));
        expect(notes.map(n => n.realValue)).toEqual([48, 52, 55, 60]);
        expect(notes.map(n => n.displayValue)).toEqual([60, 64, 67, 72]);
        // alphaTab counts strings from the lowest one.
        expect(notes.map(n => [7 - n.string, n.fret])).toEqual([[5, 3], [4, 2], [3, 0], [2, 1]]);
        expect(staff).toMatchObject({ showTablature: true, showStandardNotation: true, standardNotationLineCount: 5 });
        expect(staff.tuning).toEqual(guitar);
    });
    it('does not take a grace note for a long one', () => {
        const grace = note('G', 4).replace('<duration>1</duration>', '').replace('<note>', '<note><grace/>');
        const { notes } = load(score(clef('G'), note('A', 4) + grace + note('A', 4)));
        expect(notes.map(n => [7 - n.string, n.fret])).toEqual([[3, 2], [3, 0], [3, 2]]);
    });
    it('does not shift twice when the clef or the file says so already', () => {
        const low = note('C', 3) + note('E', 3) + note('G', 3) + note('C', 4);
        expect(load(score(clef('G', '<clef-octave-change>-1</clef-octave-change>'), low)).notes.map(n => n.realValue)).toEqual([48, 52, 55, 60]);
        const said = score(clef('G') + '<transpose><chromatic>0</chromatic><octave-change>-1</octave-change></transpose>', scale);
        expect(load(said).notes.map(n => n.realValue)).toEqual([48, 52, 55, 60]);
    });
    it('knows the ukulele', () => {
        const { notes, staff } = load(score(clef('G'), scale), 'ukulele', 'tablature');
        expect(notes.map(n => n.realValue)).toEqual([60, 64, 67, 72]);
        expect(staff).toMatchObject({ showTablature: true, showStandardNotation: false });
        expect(staff.tuning).toEqual(ukulele);
    });
    it('takes the positions of a tablature staff, which then does not sound a second time', () => {
        const both = score(
            `<staves>2</staves>${clef('G')}${clef('TAB', '', 2)}`,
            `${scale}<backup><duration>4</duration></backup>${note('C', 4, tab(6, 8), 2)}${note('E', 4, tab(5, 7), 2)}${note('G', 4, tab(4, 5), 2)}${note('C', 5, tab(3, 5), 2)}`
        );
        const { notes, loaded } = load(both);
        expect(loaded.tracks[0].staves).toHaveLength(1);
        expect(notes.map(n => [7 - n.string, n.fret])).toEqual([[6, 8], [5, 7], [4, 5], [3, 5]]);
        expect(notes.map(n => n.realValue)).toEqual([48, 52, 55, 60]);
    });
    it('goes by the note when the position in the file does not fit', () => {
        // String 1, fret 0 is an E, unless the note was corrected or the guitar is tuned in another way.
        const { notes } = load(score(clef('G'), note('G', 5, tab(1, 0)) + note('E', 5, tab(1, 0)) + note('D', 3, tab(6, 0)) + note('C', 5)));
        expect(notes.map(n => n.realValue)).toEqual([67, 64, 38, 60]);
        expect([7 - notes[1].string, notes[1].fret]).toEqual([1, 0]);
    });
    it('finds a string that is free when one note of a chord has lost its position', () => {
        const chord = (el: string) => el.replace('<note>', '<note><chord/>');
        const { notes } = load(score(clef('G'), note('E', 4, tab(5, 7)) + chord(note('A', 4)) + chord(note('E', 5, tab(3, 9)))));
        expect(notes.map(n => [7 - n.string, n.fret])).toEqual([[5, 7], [4, 7], [3, 9]]);
    });
    it('keeps a tied note on its string', () => {
        const tie = (type: string) => `<tie type="${type}"/><notations><tied type="${type}"/></notations>`;
        const { notes } = load(score(clef('G'), note('B', 4, tie('start')) + note('B', 4, tie('stop')) + note('C', 5).replace('<note>', '<note><chord/>') + note('G', 5).replace('<note>', '<note><chord/>')));
        expect(notes.map(n => n.realValue)).toEqual([59, 59, 60, 67]);
        expect(notes[1].string).toBe(notes[0].string);
        expect(new Set(notes.slice(1).map(n => n.string)).size).toBe(3);
    });
    it('finds different strings for two ties that end in the same chord', () => {
        const tie = (type: string) => `<tie type="${type}"/><notations><tied type="${type}"/></notations>`;
        const long = note('B', 4, tie('start')).replace('<duration>1', '<duration>2') + note('B', 4, tie('stop'));
        const late = `<backup><duration>3</duration></backup><forward><duration>1</duration></forward>${(note('C', 5, tie('start')) + note('C', 5, tie('stop'))).replaceAll('<voice>1', '<voice>2')}`;
        const { notes } = load(score(clef('G'), long + late));
        expect(notes.map(n => n.realValue)).toEqual([59, 59, 60, 60]);
        const strings = notes.map(n => n.string);
        expect([strings[0], strings[2]]).toEqual([strings[1], strings[3]]);
        expect(strings[0]).not.toBe(strings[2]);
    });
    it('keeps the pitch of harmonics', () => {
        const harmonic = '<notations><technical><harmonic><natural/></harmonic></technical></notations>';
        expect(load(score(clef('G'), note('A', 5, harmonic) + note('B', 5, harmonic))).notes.map(n => n.realValue)).toEqual([69, 71]);
    });
    it('keeps music that is only on the tablature staff', () => {
        const rest = '<note><rest measure="yes"/><duration>4</duration><voice>1</voice><staff>1</staff></note>';
        const { notes } = load(score(`<staves>2</staves>${clef('G')}${clef('TAB', '', 2)}`, `${rest}<backup><duration>4</duration></backup>${note('E', 4, tab(5, 7), 2)}`));
        expect(notes).toHaveLength(1);
    });
    it('keeps a tablature staff with other music than the notes', () => {
        const { notes } = load(score(`<staves>2</staves>${clef('G')}${clef('TAB', '', 2)}`, `${note('E', 5)}<backup><duration>1</duration></backup>${note('C', 4, tab(5, 3), 2)}${note('E', 4, tab(4, 2), 2)}`));
        expect(notes).toHaveLength(3);
    });
    it('finds the notes also when the tablature is the upper staff', () => {
        const { notes, loaded } = load(
            score(`<key number="1"><fifths>0</fifths></key><key number="2"><fifths>0</fifths></key><staves>2</staves>${clef('TAB')}${clef('G', '', 2)}`, `${note('E', 4, tab(5, 7))}<backup><duration>1</duration></backup>${note('E', 4, '', 2)}`)
        );
        expect(loaded.tracks[0].staves).toHaveLength(1);
        expect(notes.map(n => [7 - n.string, n.fret])).toEqual([[5, 7]]);
    });
    it('takes the positions of a tablature that is a part of its own', () => {
        const part = (id: string, content: string) => `<part id="${id}"><measure number="1"><attributes><divisions>1</divisions>${content}</measure></part>`;
        const { notes, loaded } = load(
            `<score-partwise><part-list><score-part id="P1"><part-name>G</part-name></score-part><score-part id="P2"><part-name>T</part-name></score-part></part-list>${part('P1', `${clef('G')}</attributes>${scale}`)}${part('P2', `${clef('TAB')}</attributes>${note('C', 4, tab(6, 8)) + note('E', 4, tab(5, 7)) + note('G', 4, tab(4, 5)) + note('C', 5, tab(3, 5))}`)}</score-partwise>`
        );
        expect(loaded.tracks).toHaveLength(1);
        expect(notes.map(n => [7 - n.string, n.fret])).toEqual([[6, 8], [5, 7], [4, 5], [3, 5]]);
    });
    it('reads fingering numbers as those of a guitarist', () => {
        const [first] = load(score(clef('G'), note('A', 4, '<notations><technical><fingering>1</fingering></technical></notations>'))).notes;
        expect(first.leftHandFinger).toBe(alphaTab.model.Fingers.IndexFinger);
    });
    it('plays a note once that two voices share', () => {
        const melody = `<note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice></note>`;
        const { notes } = load(score(clef('G'), `${melody}<backup><duration>4</duration></backup>${melody.replaceAll('<voice>1', '<voice>2')}`));
        expect(notes.map(n => [7 - n.string, n.fret])).toEqual([[4, 2], [4, 2]]);
    });
    it('keeps notes that are too low for the instrument', () => {
        expect(load(score(clef('G'), note('C', 3) + scale)).notes.map(n => n.realValue)).toEqual([36, 48, 52, 55, 60]);
    });
});

describe('sounds', () => {
    const source =
        '<score-partwise><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1"><measure number="1">' +
        '<note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration></note></measure></part></score-partwise>';
    /** What is played: the program of each track, also as written into its first beat. */
    const programsOf = (score: alphaTab.model.Score) =>
        score.tracks.map(t => [t.playbackInfo.program, ...t.staves[0].bars[0].voices[0].beats[0].automations.filter(a => a.type === alphaTab.model.AutomationType.Instrument).map(a => a.value)]);
    const load = (version: 'simple' | 'strum') => alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(addStrings(arrange(source, 'guitar', version, 0).xml, 'guitar')));
    it('changes the strings, but not the piano of the melody next to them', () => {
        const strummed = load('strum');
        setInstrument(strummed, 'guitar');
        setStrumming(strummed, true);
        setStringSound(strummed, 'steel', true);
        expect(programsOf(strummed)).toEqual([[25, 25], [0, 0]]);
        const picked = load('simple');
        setStringSound(picked, 'steel', false);
        expect(programsOf(picked)).toEqual([[25, 25]]);
        setStringSound(picked, 'nylon', false);
        expect(programsOf(picked)).toEqual([[24, 24]]);
    });
});
