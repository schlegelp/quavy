import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { barLength, type Event, isRest, midiOf, readBar, staffOf } from '../src/bar';
import { arrange } from '../src/arrange';
import { chooseNotes, ease } from '../src/ease';
import type { Easing } from '../src/messages';
import { readMusicXml } from '../src/musicxml';
import { parseScore } from '../src/score';
import { all, children } from '../src/xml';
import { back, bar, piano, play, read } from './piano';
import { load } from './scores';

const asWritten: Easing = { reach: null, notes: null, rhythm: 'all', semitones: 0 };
const eased = (bars: string[], easing: Partial<Easing>) => read(ease(piano(bars), { ...asWritten, ...easing }).xml).voices;
const tune = play('E5', 2, 1) + play('D5', 2, 1) + play('C5', 4, 1);
const pick = (task: Partial<Parameters<typeof chooseNotes>[0]>) =>
    [...chooseNotes({ isLeft: false, struck: [], held: [], others: [], reach: Infinity, notes: Infinity, ...task }).values()].filter(p => p !== null).sort((a, b) => a - b);

describe('choosing the notes of a hand', () => {
    it('keeps what fits', () => expect(pick({ struck: [60, 64, 67, 72], reach: 12 })).toEqual([60, 64, 67, 72]));
    it('moves far notes closer, below the melody and above the bass', () => {
        expect(pick({ struck: [57, 72], reach: 12 })).toEqual([69, 72]);
        expect(pick({ isLeft: true, struck: [41, 60], others: [72], reach: 12 })).toEqual([41, 48]);
    });
    it('leaves out far notes that would only double another one, or sound muddy', () => {
        expect(pick({ struck: [60, 76, 84], reach: 12 })).toEqual([76, 84]);
        expect(pick({ isLeft: true, struck: [36, 52], others: [72], reach: 12 })).toEqual([36]);
    });
    it('prefers the third to a doubled note or the fifth', () => {
        expect(pick({ struck: [60, 64, 67, 72], others: [48], notes: 2 })).toEqual([64, 72]);
        expect(pick({ isLeft: true, struck: [48, 52, 55, 60], others: [79], notes: 2 })).toEqual([48, 52]);
    });
    it('keeps the melody and the bass when a hand plays alone', () => expect(pick({ struck: [60, 64, 67, 71], notes: 2 })).toEqual([60, 71]));
    it('never leaves out a tune above the bass in the left hand', () => {
        expect(pick({ isLeft: true, struck: [36, 60], tune: 60, others: [76], reach: 12 })).toEqual([48, 60]);
        expect(pick({ isLeft: true, struck: [40, 60], tune: 60, others: [76], reach: 12, notes: 1 })).toContain(60);
    });
    it('counts what the hand still holds, but lets go of a bass far below', () => {
        expect(pick({ struck: [57, 60, 64], held: [72], others: [48], reach: 12, notes: 3 })).toEqual([64, 69]);
        expect(pick({ isLeft: true, struck: [60, 64, 67], held: [36], others: [76], reach: 12 })).toEqual([60, 64, 67]);
    });
});

describe('making a piano piece easier', () => {
    it('changes nothing if everything fits', () => {
        const { changed, bars } = ease(piano([bar(tune, play('C3 G3', 8, 2))]), { reach: 12, notes: 3, rhythm: 'beat', semitones: 0 });
        expect([changed, bars]).toEqual([0, 1]);
    });
    it('brings chords into reach, with their signs and staves', () => {
        const { xml, changed } = ease(piano([bar(play('E4 C5 E5 A5', 8, 1), play('F2 C4', 8, 2))]), { ...asWritten, reach: 12 });
        expect(changed).toBe(1);
        expect(read(xml).voices).toEqual([['0:81+76+72'], ['0:48+41']]);
        expect(children(read(xml).measure, 'note').map(staffOf)).toEqual([1, 1, 1, 2, 2]);
        expect(all(read(xml).measure, 'clef')).toHaveLength(2);
    });
    it('plays broken chords as chords, once a beat or on the main beats', () => {
        const broken = ['C3', 'G3', 'E3', 'G3', 'C3', 'G3', 'E3', 'G3'].map(n => play(n, 1, 2)).join('');
        expect(eased([bar(tune, broken)], { rhythm: 'beat' })[1]).toEqual(['0:55+48', '2:55+52', '4:55+48', '6:55+52']);
        expect(eased([bar(tune, broken)], { rhythm: 'main' })[1]).toEqual(['0:55+52+48', '4:55+52+48']);
        expect(eased([bar(tune, broken)], { rhythm: 'main', notes: 1 })[1]).toEqual(['0:48', '4:48']);
    });
    it('leaves the left hand alone while it has the melody', () => {
        const run = ['C3', 'D3', 'E3', 'F3', 'G3', 'A3', 'B3', 'C4'].map(n => play(n, 1, 2)).join('');
        const rest = '<note><rest/><duration>8</duration><voice>1</voice><type>whole</type><staff>1</staff></note>';
        expect(eased([bar(rest, run)], { rhythm: 'main' })[1]).toHaveLength(8);
    });
    it('finds a tune in the left hand below chords after the beat', () => {
        const rest = (length: number, type: string) => `<note><rest/><duration>${length}</duration><voice>1</voice><type>${type}</type><staff>1</staff></note>`;
        const chords = rest(1, 'eighth') + [1, 2, 1, 2, 1].map(n => play('G4 C5', n, 1)).join('');
        const low = ['C3', 'D3', 'E3', 'F3', 'G3', 'F3', 'E3', 'D3'].map(n => play(n, 1, 2)).join('');
        const [upper, lower] = eased([bar(chords, low)], { rhythm: 'main' });
        expect(lower).toHaveLength(8);
        expect(upper).toEqual(['1:72+67', '4:72+67']);
    });
    it('finds a tune that dips below repeated chords in the same hand', () => {
        const chords = play('G4 C5', 2, 1).repeat(3).replace(/<voice>1/g, '<voice>3');
        const pause = '<note><rest/><duration>2</duration><voice>3</voice><type>quarter</type><staff>1</staff></note>';
        const low = play('G3', 4, 1) + play('A3', 2, 1) + play('C4', 2, 1);
        const [melody, , accompaniment] = eased([bar(low, play('C3', 8, 2)) + back + pause + chords], { rhythm: 'main' });
        expect(melody).toEqual(['0:55', '4:57', '6:60']);
        expect(accompaniment).toEqual(['2:67+72', '4:72+67']);
    });
    it('does not take a passing note for the bass, and keeps notes that belong together', () => {
        const passing = ['E3', 'D3', 'E3', 'G3'].map(n => play(n, 1, 2)).join('');
        expect(eased([bar(tune, passing + play('A3 D4 E4', 2, 2) + play('A3 D4 E4', 2, 2))], { rhythm: 'main' })[1]).toEqual(['0:55+52', '4:64+62+57']);
    });
    it('lets the melody go on alone between the beats', () => {
        const chords = play('C5 E5', 1, 1) + play('D5 F5', 1, 1) + play('E5 G5', 2, 1) + play('C5 E5', 4, 1);
        expect(eased([bar(chords, play('C3', 8, 2))], { rhythm: 'beat' })[0]).toEqual(['0:72+76', '1:77', '2:76+79', '4:72+76']);
    });
    it('keeps tied notes together, also over the bar line', () => {
        const start = '<tie type="start"/>';
        const stop = '<tie type="stop"/>';
        const { xml } = ease(piano([bar(play('E5', 8, 1), play('F2 C4', 8, 2, start)), bar(play('E5', 8, 1), play('F2 C4', 8, 2, stop))]), { ...asWritten, reach: 12 });
        expect([read(xml).voices[1], read(xml, 1).voices[1]]).toEqual([['0:48+41'], ['0:48+41']]);
        expect(xml.match(/<tie /g)).toHaveLength(4);
    });
    it('removes ties that lost their other end', () => {
        const left = play('C3', 1, 2) + play('E3', 1, 2) + play('G3', 1, 2) + play('E3', 1, 2) + play('C3', 4, 2, '<tie type="start"/>');
        const { xml } = ease(piano([bar(tune, left.replace(/(<octave>3<\/octave><\/pitch><duration>1<\/duration>)(<voice>2<\/voice><type>eighth<\/type><staff>2<\/staff><\/note><note><pitch><step>C)/, '$1<tie type="stop"/>$2')), bar(tune, play('C3', 8, 2, '<tie type="stop"/>'))]), { ...asWritten, rhythm: 'main' });
        const ties = all(parseScore(xml).doc.documentElement, 'tie').map(t => t.getAttribute('type'));
        expect(ties).toEqual(['start', 'stop']);
    });
    it('only changes the piano next to a singer', () => {
        const song = piano([bar(play('E4 C5 E5 A5', 8, 1), play('F2 C4', 8, 2))])
            .replace('<part id="P1">', `<part id="P0"><measure number="1"><attributes><divisions>2</divisions></attributes>${play('C4 C6', 8, 1)}</measure></part><part id="P1">`)
            .replace('<score-part id="P1">', '<score-part id="P0"><part-name/></score-part><score-part id="P1">');
        expect(read(ease(song, { ...asWritten, reach: 12 }).xml).voices).toEqual([['0:60+84']]);
    });
    const rest = (length: number, voice: number, staff: number) => `<note><rest/><duration>${length}</duration><voice>${voice}</voice><type>${{ 1: 'eighth', 2: 'quarter', 4: 'half', 8: 'whole' }[length]}</type><staff>${staff}</staff></note>`;
    /** The same notes in another voice. */
    const inVoice = (voice: number, notes: string) => notes.replace(/<voice>\d<\/voice>/g, `<voice>${voice}</voice>`);
    /** Parts with one staff each. */
    const parts = (...bars: { notes: string; clef: string }[]) =>
        `<score-partwise><part-list>${bars.map((_, i) => `<score-part id="P${i}"><part-name/></score-part>`).join('')}</part-list>${bars
            .map(({ notes, clef }, i) => `<part id="P${i}"><measure number="1"><attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>${clef}</sign><line>${clef === 'F' ? 4 : 2}</line></clef></attributes>${notes.replace(/<staff>\d<\/staff>/g, '')}</measure></part>`)
            .join('')}</score-partwise>`;
    const partsOf = (xml: string) => parseScore(xml).bars.map(([m]) => readBar(m).voices.flatMap(v => v.events).map(e => e.notes.map(midiOf).join('+')));

    it('finds the hands below a singer in parts or staves of their own', () => {
        const [singer, right, left] = [play('C4 C6', 8, 1), play('E5', 8, 1), play('F2 C4', 8, 1)];
        const three = parts({ notes: singer, clef: 'G' }, { notes: right, clef: 'G' }, { notes: left, clef: 'F' });
        expect(partsOf(ease(three, { ...asWritten, reach: 12 }).xml)).toEqual([['60+84'], ['76'], ['48+41']]);
        const staves = piano([play('C4 C6', 8, 1) + back + play('E5', 8, 2) + back + play('F2 C4', 8, 3)]);
        expect(read(ease(staves, { ...asWritten, reach: 12 }).xml).voices).toEqual([['0:60+84'], ['0:76'], ['0:48+41']]);
    });
    it('counts the voices of a hand together', () => {
        const chords = inVoice(3, Array(4).fill(rest(1, 2, 2) + play('G3 B3', 1, 2)).join(''));
        const low = play('E3', 2, 2).repeat(4);
        const { voices } = read(ease(piano([bar(tune, low) + back + chords]), { ...asWritten, rhythm: 'beat' }).xml);
        expect(voices).toEqual([['0:76', '2:74', '4:72'], ['0:59+55+52', '2:59+55+52', '4:59+55+52', '6:59+55+52']]);
    });
    it('lets a long note go on instead of playing it again', () => {
        const long = play('C3', 1, 2) + play('G3', 1, 2).replace('<duration>1</duration>', '<duration>6</duration>').replace('<type>eighth</type>', '<type>half</type><dot/>') + play('E3', 1, 2);
        expect(eased([bar(tune, long)], { rhythm: 'beat' })[1]).toEqual(['0:55+48', '6:52']);
    });
    it('plays once a beat, also if the start of a tie is gone', () => {
        const [start, stop] = ['start', 'stop'].map(type => `<tie type="${type}"/>`);
        const syncopated = play('C3', 1, 2) + play('G3', 1, 2, start) + play('G3', 1, 2, stop) + play('E3', 1, 2) + play('C3', 4, 2);
        const [, left] = eased([bar(tune, syncopated)], { rhythm: 'beat' });
        expect(left).toEqual(['0:55+48', '2:52', '4:48']);
        // Over the bar line.
        const first = play('C3', 4, 2) + play('C3', 2, 2) + play('E3', 1, 2) + play('G3', 1, 2, start);
        const second = play('G3', 1, 2, stop) + play('E3', 1, 2) + play('C3', 2, 2) + play('C3', 4, 2);
        const { xml } = ease(piano([bar(tune, first), bar(tune, second)]), { ...asWritten, rhythm: 'beat' });
        expect(read(xml, 1).voices[1]).toEqual(['0:55+52', '2:48', '4:48']);
        expect(xml).not.toContain('<tie');
    });
    it('leaves room for a later note of the melody', () => {
        const held = inVoice(3, play('C4 E4 G4', 8, 1));
        const { voices } = read(ease(piano([rest(2, 1, 1) + play('C5', 2, 1) + play('C5', 4, 1) + back + play('C3', 8, 2) + back + held]), { ...asWritten, reach: 12, notes: 2 }).xml);
        expect(voices[2]).toHaveLength(1);
        expect(voices[2][0].split('+')).toHaveLength(1);
    });
    it('finds the main beats after an upbeat in the middle', () => {
        const eighths = (names: string) => names.split(' ').map(n => play(n, 1, 2)).join('');
        const short = play('E5', 2, 1) + play('D5', 4, 1) + '<backup><duration>6</duration></backup>' + eighths('C3 E3 G3 E3 C3 E3');
        const end = '<barline location="right"><repeat direction="backward"/></barline>';
        const whole = bar(tune, play('C3', 8, 2));
        const { xml } = ease(piano([whole + end, short, whole]), { ...asWritten, rhythm: 'main' });
        expect(read(xml, 1).voices[1].map(v => v.split(':')[0])).toEqual(['0', '2']);
    });
    const broken = ['C3', 'G3', 'E3', 'G3', 'C3', 'G3', 'E3', 'G3'].map(n => play(n, 1, 2)).join('');
    const tied = { start: '<tie type="start"/>', stop: '<tie type="stop"/>' };
    it('leaves a singer on a staff above the piano alone', () => {
        const singer = play('C5 G5', 1, 1) + play('D5 A5', 1, 1) + play('E5 B5', 2, 1) + play('C5 G5', 4, 1);
        const song = piano([singer + back + play('E4', 8, 2) + back + broken.replace(/<(voice|staff)>2/g, '<$1>3')]).replace('<staves>2', '<staves>3');
        const { voices } = read(ease(song, { ...asWritten, rhythm: 'main' }).xml);
        expect(voices[0]).toEqual(['0:72+79', '1:74+81', '2:76+83', '4:72+79']);
        expect(voices[2]).toEqual(['0:55+52+48', '4:55+52+48']);
    });
    it('takes chords after a rest for the melody if they are on the beat', () => {
        const chords = rest(2, 1, 1) + play('E4 E5', 2, 1) + play('F4 F5', 2, 1) + play('G4 G5', 2, 1);
        const [right, left] = eased([bar(chords, broken)], { rhythm: 'main' });
        expect(right).toHaveLength(3);
        expect(left).toEqual(['0:55+52+48', '4:55+52+48']);
    });
    it('does not play a bass again that is tied over the bar line', () => {
        const first = play('G2', 4, 2) + play('C3', 4, 2, tied.start);
        const long = play('C3', 2, 2, tied.stop).replace('<duration>2', '<duration>6').replace('quarter</type>', 'half</type><dot/>');
        const second = long + play('G3', 1, 2) + play('E3', 1, 2);
        const { xml } = ease(piano([bar(tune, first), bar(tune, second)]), { ...asWritten, rhythm: 'main' });
        expect(read(xml, 1).voices[1]).toEqual(['0:48', '4:55+52']);
        expect(xml.match(/<tie /g)).toHaveLength(2);
    });
    it('keeps a long bass below a broken chord', () => {
        const above = inVoice(3, rest(1, 2, 2) + ['G3', 'C4', 'G3', 'E3', 'G3', 'C4', 'G3'].map(n => play(n, 1, 2)).join(''));
        const { voices, measure } = read(ease(piano([bar(tune, play('C2', 8, 2)) + back + above]), { ...asWritten, rhythm: 'beat' }).xml);
        expect(voices[1]).toEqual(['0:36']);
        // The first chord comes together with the bass.
        expect(voices[2].map(v => v.split(':')[0])).toEqual(['0', '2', '4', '6']);
        expect(readBar(measure).voices[1].events[0].length).toBe(barLength(readBar(measure)));
    });
    it('finds the beat after triplets that do not add up', () => {
        const triplet = ['E5 G5', 'F5 A5', 'G5 B5'].map(n => play(n, 1, 1).replace(/<duration>1/g, '<duration>333')).join('');
        const long = (notes: string) => notes.replace(/<duration>(\d)</g, (_, n) => `<duration>${n * 500}<`);
        const upper = triplet + long(play('C5 E5', 2, 1) + play('D5 F5', 4, 1));
        const xml = piano([upper + long(back) + long(broken)]).replace('<divisions>2', '<divisions>500');
        const [right] = read(ease(xml, { ...asWritten, rhythm: 'beat' }).xml).voices;
        expect(right.map(v => v.split(':')[1])).toEqual(['76+79', '81', '83', '72+76', '74+77']);
    });
    it('does not turn a solo of the left hand into chords', () => {
        const upper = play('E5', 4, 1) + rest(4, 1, 1);
        // A rest lies across the middle of the bar.
        const lower = play('C3', 1, 2) + play('G3', 1, 2) + play('E3', 1, 2) + rest(2, 2, 2) + play('D3', 1, 2) + play('E3', 1, 2) + play('F3', 1, 2);
        expect(eased([bar(upper, lower)], { rhythm: 'main' })[1]).toEqual(['0:55+52+48', '5:50', '6:52', '7:53']);
    });
    it('only takes two parts for the hands of one person if they belong together', () => {
        const two = parts({ notes: broken.replace(/<octave>3/g, '<octave>5'), clef: 'G' }, { notes: broken, clef: 'F' });
        const named = (...names: string[]) => names.reduce((xml, name) => xml.replace('<part-name/>', `<part-name>${name}</part-name>`), two);
        const lowOf = (xml: string) => partsOf(ease(xml, { ...asWritten, rhythm: 'main' }).xml)[1].length;
        expect([two, named('Piano', 'Piano'), named('Right hand', 'Left hand'), named('Soprano', 'Bass')].map(lowOf)).toEqual([2, 2, 2, 8]);
    });
    it('keeps chords after the beat there while another voice holds a note', () => {
        const chords = inVoice(3, rest(4, 2, 2) + rest(1, 2, 2) + play('G3', 1, 2) + play('E3', 1, 2) + play('G3', 1, 2));
        const { voices } = read(ease(piano([bar(tune, play('C2', 8, 2)) + back + chords]), { ...asWritten, rhythm: 'main' }).xml);
        expect(voices.slice(1)).toEqual([['0:36'], ['5:55+52']]);
    });
    it('strikes a note if the melody left out the one it was tied to', () => {
        const upper = play('C5 E5', 1, 1) + play('D5 F5', 1, 1, tied.start) + play('F5', 2, 1) + play('E5', 4, 1);
        const below = inVoice(3, rest(2, 1, 1) + play('D5', 1, 1, tied.stop) + play('B4', 1, 1) + rest(4, 1, 1));
        const { xml } = ease(piano([bar(upper, play('C3', 8, 2)) + back + below]), { ...asWritten, rhythm: 'beat' });
        expect(read(xml).voices[2]).toEqual(['2:74+71']);
    });
    it('writes merged chords on the staff of the notes, also after a rest on the other one', () => {
        const left = rest(2, 2, 1) + ['C3', 'E3', 'G3', 'E3', 'C3', 'E3'].map(n => play(n, 1, 2)).join('');
        const { measure } = read(ease(piano([bar(tune, left)]), { ...asWritten, rhythm: 'main' }).xml);
        expect(children(measure, 'note').filter(n => (midiOf(n) ?? 99) < 60).map(staffOf)).toEqual(children(measure, 'note').filter(n => (midiOf(n) ?? 99) < 60).map(() => 2));
    });
    it('leaves chords to strum alone', () => {
        const source = arrange(piano([bar(tune, play('C3 G3', 8, 2)), bar(tune, play('C3 G3', 8, 2))]), 'guitar', 'strum', null).xml;
        expect(ease(source, { reach: 11, notes: 2, rhythm: 'main', semitones: 0 }).changed).toBe(0);
    });
    describe('in another key', () => {
        const minor = piano([bar(play('Db5', 4, 1) + play('A4', 4, 1), play('Bb2', 8, 2)), bar(play('Bb4', 8, 1), play('Bb2', 8, 2))], -5);
        it('offers the easiest keys first, and the original at the end', () => {
            const { keys } = ease(minor, asWritten);
            expect(keys.map(k => k.name)).toEqual(['A minor', 'D minor', 'B♭ minor']);
            expect(keys.map(k => k.fifths)).toEqual([0, -1, -5]);
            expect([keys[0].semitones, keys.at(-1)!.semitones]).toEqual([-1, 0]);
        });
        it('offers no other key for a piece that is easy already', () => expect(ease(piano([bar(tune, play('C3', 8, 2))]), asWritten).keys.map(k => k.name)).toEqual(['C major']));
        it('moves the notes and the key, and keeps the names of accidentals', () => {
            const { xml, changed } = ease(minor.replace('</voice>', '</voice><accidental>flat</accidental>'), { ...asWritten, semitones: -1 });
            expect(xml).toContain('<fifths>0</fifths>');
            expect(xml).not.toContain('<accidental');
            expect(read(xml).voices).toEqual([['0:72', '4:68'], ['0:45']]);
            // The seventh step of A minor is G sharp, not A flat.
            expect(all(read(xml).measure, 'step').map(s => s.textContent)).toEqual(['C', 'G', 'A']);
            // This counts what gets easier apart from the key.
            expect(changed).toBe(0);
        });
        it('names a piece that ends in another key after its beginning', () => {
            const changing = minor.replace('<measure number="2">', '<measure number="2"><attributes><key><fifths>-2</fifths></key></attributes>');
            expect(ease(changing, asWritten).keys.at(-1)!.name).toBe('D♭ major / B♭ minor');
        });
        it('offers no other key next to a guitar with frets', () =>
            expect(ease(minor.replace('</staff></note>', '</staff><notations><technical><string>1</string><fret>9</fret></technical></notations></note>'), asWritten).keys.map(k => k.name)).toEqual(['B♭ minor']));
        it('writes a key at the start if there was none, and leaves drums alone', () => {
            const { xml } = ease(minor.replace(/<key>.*?<\/key>/, ''), { ...asWritten, semitones: -1 });
            expect(all(read(xml).measure, 'fifths').map(f => f.textContent)).toEqual(['5']);
            const drums = minor
                .replace('<part id="P1">', `<part id="P0">${['1', '2'].map(n => `<measure number="${n}"><attributes><divisions>2</divisions><clef><sign>percussion</sign></clef></attributes>${play('D2', 8, 1)}</measure>`).join('')}</part><part id="P1">`)
                .replace('<score-part id="P1">', '<score-part id="P0"><part-name/></score-part><score-part id="P1">');
            expect(read(ease(drums, { ...asWritten, semitones: -1 }).xml).voices).toEqual([['0:38']]);
        });
        it('gives a part without a key that of the piano', () => {
            const singer = `<part id="P0">${['1', '2'].map(n => `<measure number="${n}"><attributes><divisions>2</divisions></attributes>${play('Bb4', 8, 1)}</measure>`).join('')}</part>`;
            const song = minor.replace('<part id="P1">', `${singer}<part id="P1">`).replace('<score-part id="P1">', '<score-part id="P0"><part-name/></score-part><score-part id="P1">');
            const { measure, voices } = read(ease(song, { ...asWritten, semitones: -1 }).xml);
            expect([voices, all(measure, 'fifths').map(f => f.textContent)]).toEqual([[['0:69']], ['0']]);
        });
        it('moves the signs at trills, and leaves only bars with drums alone', () => {
            const trill = '<notations><ornaments><trill-mark/><accidental-mark>natural</accidental-mark></ornaments></notations></note>';
            const { xml } = ease(minor.replace('</note>', trill).replace('<measure number="2">', '<measure number="2"><attributes><clef number="2"><sign>percussion</sign></clef></attributes>'), { ...asWritten, semitones: -1 });
            // E natural above D flat becomes D sharp above C.
            expect(all(read(xml).measure, 'accidental-mark')[0].textContent).toBe('sharp');
            expect(read(xml).voices).toEqual([['0:72', '4:68'], ['0:45']]);
            expect(read(xml, 1).voices).toEqual([['0:69'], ['0:46']]);
        });
        it('takes a piano that only rests', () => {
            const rests = minor.replace(/<pitch>.*?<\/pitch>/g, '<rest/>');
            const song = rests.replace('<staves>2</staves>', '<staves>3</staves>').replaceAll('<staff>2</staff>', '<staff>3</staff>').replaceAll('<staff>1</staff>', '<staff>2</staff>').replace('</attributes>', `</attributes>${play('Db5', 8, 1)}${back}`);
            expect(ease(song, asWritten).keys).toHaveLength(1);
        });
        it('moves a singer and the names of chords too', () => {
            const name = '<harmony><root><root-step>E</root-step><root-alter>-1</root-alter></root><kind>minor</kind><bass><bass-step>B</bass-step><bass-alter>-1</bass-alter></bass></harmony>';
            const song = minor
                .replace('<part id="P1">', `<part id="P0">${['1', '2'].map(n => `<measure number="${n}"><attributes><divisions>2</divisions><key><fifths>-5</fifths></key></attributes>${name}${play('Bb4', 8, 1)}</measure>`).join('')}</part><part id="P1">`)
                .replace('<score-part id="P1">', '<score-part id="P0"><part-name/></score-part><score-part id="P1">');
            const { xml } = ease(song, { ...asWritten, semitones: -1 });
            expect(read(xml).voices).toEqual([['0:69']]);
            expect([all(read(xml).measure, 'root')[0].textContent, all(read(xml).measure, 'bass')[0].textContent]).toEqual(['D', 'A']);
        });
    });
    it('takes over the speed mark of a scan', () => expect(ease(piano([bar(tune, play('C3', 8, 2))]), asWritten, 'Allegro').xml).toContain('>Allegro</words>'));
});

const folder = '../app/assets/examples';
const examples = readdirSync(folder).filter(f => f.endsWith('.mxl') && !/carcassi|greensleeves/.test(f));
// All 48 together take too long, so each value comes up at least once.
const all48: Easing[] = [11, 12, 14, null].flatMap(reach => [2, 3, 4, null].flatMap(notes => (['all', 'beat', 'main'] as const).map((rhythm, i) => ({ reach, notes, rhythm, semitones: [0, -1, 3][i] }))));
const choices = process.env.ALL_SETTINGS ? all48 : all48.filter((_, i) => i % 13 === 0);

/** What each hand strikes in a bar, by the time. */
function strikes(measure: Element) {
    const result = new Map<string, number[]>();
    const isStruck = (e: Event) => !e.isGrace;
    for (const event of readBar(measure).voices.flatMap(v => v.events).filter(isStruck)) {
        for (const note of event.notes.filter(n => !isRest(n) && !children(n, 'tie').some(t => t.getAttribute('type') === 'stop'))) {
            const key = `${staffOf(note)} ${event.start}`;
            result.set(key, [...(result.get(key) ?? []), midiOf(note)!]);
        }
    }
    return result;
}

describe.each(examples)('%s', name => {
    const source = readMusicXml(new Uint8Array(readFileSync(`${folder}/${name}`)));
    const before = parseScore(source).bars[0];
    it('fits the hand with all settings, in bars as long as before', () => {
        for (const easing of choices) {
            const { xml } = ease(source, easing);
            const after = parseScore(xml).bars[0];
            for (const [i, measure] of after.entries()) {
                const place = `${JSON.stringify(easing)} bar ${i + 1}`;
                expect(barLength(readBar(measure)), place).toBe(barLength(readBar(before[i])));
                for (const [at, pitches] of strikes(measure)) {
                    expect(new Set(pitches).size, `${place} at ${at}`).toBeLessThanOrEqual(easing.notes ?? 99);
                    expect(Math.max(...pitches) - Math.min(...pitches), `${place} at ${at}`).toBeLessThanOrEqual(easing.reach ?? 99);
                }
            }
        }
    });
    it('can still be opened', () => {
        const { xml } = ease(source, { reach: 11, notes: 2, rhythm: 'main', semitones: 0 });
        expect(load(xml).masterBars).toHaveLength(load(source).masterBars.length);
    });
});
