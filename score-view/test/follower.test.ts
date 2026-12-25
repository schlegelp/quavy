import * as alphaTab from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { arrange } from '../src/arrange';
import { ChordFollower } from '../src/chord-follower';
import { Follower, type Piece } from '../src/follower';
import { pieceOf } from '../src/piece';
import { unfold } from '../src/unfold';

const RATE = 24000;
const melody = [60, 64, 67, 72, 71, 67, 62, 65, 69, 74, 72, 69, 64, 67, 71, 76, 74, 71, 65, 69, 72, 77, 76, 72, 67, 71, 74, 79, 77, 74, 72, 60];
const bass = [48, 43, 50, 45, 52, 47, 53, 48];
/** Eight bars of four quarter notes, with one bass note per bar. */
const piece: Piece = {
    notes: [
        ...melody.map((midi, i) => ({ midi, start: i * 960, end: (i + 1) * 960, hand: 0 as const })),
        ...bass.map((midi, i) => ({ midi, start: i * 3840, end: (i + 1) * 3840, hand: 1 as const }))
    ],
    bars: bass.map((_, i) => i * 3840),
    skips: [],
    end: 32 * 960,
    tempos: [{ from: 0, tempo: 100 }]
};

interface Played {
    midi: number;
    at: number;
    /** 1 is normal. */
    loud?: number;
    /** Released after a quarter of a second. */
    short?: boolean;
    /** The string is not stopped, and sounds for some seconds. */
    rings?: boolean;
}

/** Plays the notes from one moment on, each at its place in time. */
function play(from: number, to: number, start: number, tempo: number, hands = [0, 1]): Played[] {
    return piece.notes
        .filter(n => hands.includes(n.hand) && n.start >= from && n.start < to)
        .map(n => ({ midi: n.midi, at: start + ((n.start - from) / 960) * (60 / tempo) }));
}

/** Sound of these notes, with quiet noise. "bumps" are knocks at these moments, such as from a chair. */
function soundOf(played: Played[], seconds: number, bumps: number[] = []): Float32Array {
    const sound = new Float32Array(Math.round(seconds * RATE));
    let seed = 1;
    for (let i = 0; i < sound.length; i++) {
        seed = (seed * 16807) % 2147483647;
        sound[i] = (seed / 2147483647 - 0.5) * 0.0005;
    }
    for (const at of bumps) {
        for (let i = 0; i < RATE / 4; i++) {
            seed = (seed * 16807) % 2147483647;
            sound[Math.round(at * RATE) + i] += 0.05 * (seed / 2147483647 - 0.5) * Math.exp((-20 * i) / RATE);
        }
    }
    for (const { midi, at, loud = 1, short, rings } of played) {
        const first = Math.round(at * RATE);
        for (let i = 0; i < (rings ? 4 : 1) * RATE && first + i < sound.length; i++) {
            const t = i / RATE;
            let wave = 0;
            for (let h = 1; h <= 6; h++) wave += Math.sin(2 * Math.PI * 440 * 2 ** ((midi - 69) / 12) * h * t) / h;
            sound[first + i] += 0.05 * loud * wave * Math.exp((rings ? -0.8 : -3) * t - (short ? Math.max(0, t - 0.25) * 40 : 0)) * Math.min(1, t * 200);
        }
    }
    return sound;
}

/** The place heard at each of these moments, in quarter notes. */
function follow(played: Played[], moments: number[], from = 0, bumps: number[] = [], music = piece): number[] {
    const follower = new (music.strummed ? ChordFollower : Follower)(music, RATE);
    follower.goTo(from);
    const sound = soundOf(played, Math.max(...moments) + 0.1, bumps);
    const heard: { at: number; place: number }[] = [];
    for (let i = 0; i < sound.length; i += 500) {
        const result = follower.push(sound.subarray(i, i + 500));
        if (result) heard.push({ at: (i + 500) / RATE, place: result.tick / 960 });
    }
    return moments.map(m => heard.findLast(h => h.at <= m)!.place);
}

const near = (found: number[], expected: number[]) => found.forEach((place, i) => expect(Math.abs(place - expected[i]), `${found} instead of ${expected}`).toBeLessThan(0.6));

describe('following', () => {
    it('waits for the first note', () => near(follow([], [1, 3]), [0, 0]));
    it('keeps up at the expected tempo', () => near(follow(play(0, 1e9, 1, 100), [4, 7, 13]), [5, 10, 20]));
    it('keeps up with slow playing', () => near(follow(play(0, 1e9, 1, 60), [5, 11, 21]), [4, 10, 20]));
    it('waits during a pause and goes on', () => {
        const played = [...play(0, 7680, 1, 100), ...play(7680, 1e9, 9, 100)];
        const [paused, after] = follow(played, [8.5, 12]);
        expect(paused).toBeGreaterThan(6.4);
        expect(paused).toBeLessThan(8.4);
        near([after], [13]);
    });
    it('finds the place after going back two bars', () => {
        const played = [...play(0, 15360, 1, 100), ...play(7680, 1e9, 11.5, 100)];
        near(follow(played, [10, 14.5]), [15, 13]);
    });
    it('follows one hand alone', () => near(follow(play(0, 1e9, 1, 100, [0]), [7, 13]), [10, 20]));
    it('stays in place when loud playing follows a soft beginning', () => {
        const softUntil = (time: number) => play(0, 1e9, 1, 100).map(n => ({ ...n, loud: n.at < time ? 0.03 : 1 }));
        near(follow(softUntil(6), [5.5, 6.7, 9]), [7.5, 9.5, 13.3]);
        near(follow(softUntil(3), [3.4, 3.8, 5]), [4, 4.7, 6.7]);
    });
    it('waits for the first note after a noise', () => {
        const [waiting, ...playing] = follow(play(0, 1e9, 16, 100), [15.5, 19, 22], 0, [1.5]);
        expect(waiting).toBeLessThan(0.5);
        near(playing, [5, 10]);
    });
    it('goes on after a short first note and a rest', () => {
        const music = { ...piece, notes: piece.notes.filter(n => n.hand === 0 && n.start % 1920 === 0) };
        const played = music.notes.map(n => ({ midi: n.midi, at: 1 + n.start / 1600, short: true }));
        near(follow(played, [2.8, 4, 6], 0, [], music), [3, 5, 8.3]);
    });
    /** The largest step of the marker within a tenth of a second, in quarter notes. */
    const largestStep = (places: number[]) => Math.max(...places.slice(1).map((p, i) => Math.abs(p - places[i])));
    const everyTenth = (from: number, to: number) => Array.from({ length: Math.round((to - from) * 10) }, (_, i) => from + i / 10);
    it('does not leap because of wrong notes', () => {
        // Every fourth note is wrong, and some of them belong to other bars.
        const played = play(0, 1e9, 1, 100).map((n, i) => (i % 4 === 2 ? { ...n, midi: melody[(i * 7) % melody.length] } : n));
        near(follow(played, [7, 13]), [10, 20]);
        expect(largestStep(follow(played, everyTenth(1.5, 19)))).toBeLessThan(1);
    });
    it('does not leap when a few notes come again', () => {
        const played = [...play(0, 9600, 1, 100), ...play(7680, 1e9, 7.3, 100)];
        expect(largestStep(follow(played, everyTenth(1.5, 20)))).toBeLessThan(1);
        near(follow(played, [13, 17]), [17.5, 24.2]);
    });
    it('does not run ahead when there are noises during a pause', () => {
        const played = [...play(0, 7680, 1, 100), ...play(7680, 1e9, 12, 100)];
        const [paused, after] = follow(played, [11.8, 15], 0, [6.8, 8, 9.1, 10.3, 11]);
        expect(paused).toBeLessThan(9.5);
        near([after], [13]);
    });
    it('keeps up when the tempo in the score changes', () => {
        const music = { ...piece, tempos: [{ from: 0, tempo: 60 }, { from: 7680, tempo: 160 }] };
        const played = [...play(0, 7680, 1, 60), ...play(7680, 1e9, 9, 160)];
        near(follow(played, [5, 12, 15], 0, [], music), [4, 16, 24]);
    });
    it('keeps up when a slow beginning is followed by a fast part', () => {
        const music = { ...piece, tempos: [{ from: 0, tempo: 40 }, { from: 3840, tempo: 170 }] };
        const played = [...play(0, 3840, 1, 40), ...play(3840, 1e9, 7, 170)];
        near(follow(played, [4, 11, 14], 0, [], music), [2, 15.3, 23.8]);
    });
    it('starts in the middle', () => near(follow(play(15360, 1e9, 1, 100), [4, 7], 15360), [21, 26]));
});

describe('following chords', () => {
    const chords = [[48, 52, 55, 60, 64], [43, 47, 50, 55, 59], [45, 52, 57, 60, 64], [41, 48, 53, 57, 60], [48, 52, 55, 60, 64], [40, 47, 52, 55, 59], [41, 48, 53, 57, 60], [43, 47, 50, 55, 59]];
    const classes = (midis: number[]) => [...new Set(midis.map(m => m % 12))];
    /** One chord per bar, on the given eighth notes. */
    const strums = (eighths: number[], from = 0, to = 8) => chords.slice(from, to).flatMap((midis, bar) => eighths.flatMap(e => midis.map(midi => ({ midi, start: (from + bar) * 3840 + e * 480 }))));
    const music: Piece = { ...piece, notes: strums([0, 2, 3, 5, 6, 7]).map(n => ({ ...n, end: n.start + 480, hand: 0 as const })), strummed: { chords: chords.map((midis, bar) => ({ from: bar * 3840, notes: classes(midis) })), beats: Array(8).fill(960) } };
    const at = (notes: { midi: number; start: number }[], start: number, tempo: number, from = 0): Played[] => notes.map(n => ({ midi: n.midi, at: start + ((n.start - from) / 960) * (60 / tempo), loud: 0.4 }));
    it('keeps up with the pattern as written', () => near(follow(at(strums([0, 2, 3, 5, 6, 7]), 1, 100), [4, 10, 16], 0, [], music), [5, 15, 25]));
    it('keeps up with another pattern and another tempo', () => near(follow(at(strums([0, 2, 4, 6]), 1, 88), [7, 13, 19], 0, [], music), [8.8, 17.6, 26.4]));
    it('keeps up while someone sings', () => {
        const voice = melody.map((midi, i) => ({ midi: midi + 1, start: i * 960 }));
        near(follow([...at(strums([0, 2, 3, 5, 6, 7]), 1, 100), ...at(voice, 1, 100)], [7, 13, 18], 0, [], music), [10, 20, 28.3]);
    });
    it('waits for the first strum after some noises', () => {
        const [waiting, ...playing] = follow(at(strums([0, 2, 4, 6]), 16, 100), [15.5, 19, 22], 0, [1.5, 6, 11], music);
        expect(waiting).toBe(0);
        near(playing, [5, 10]);
    });
    it('waits during a pause and goes on', () => {
        const played = [...at(strums([0, 2, 4, 6], 0, 3), 1, 100), ...at(strums([0, 2, 4, 6], 3), 14, 100, 3 * 3840)];
        const [paused, after] = follow(played, [13.8, 19], 0, [], music);
        expect(paused).toBeGreaterThan(10.5);
        expect(paused).toBeLessThan(14);
        near([after], [20.3]);
    });
    it('starts in the middle', () => near(follow(at(strums([0, 2, 4, 6], 4), 1, 100, 4 * 3840), [5, 8], 4 * 3840, [], music), [22.7, 27.7]));
    it('goes on through a silence in the piece', () => {
        const { chords, beats } = music.strummed!;
        const quiet = { ...music, strummed: { chords: chords.map(c => (c.from >= 2 * 3840 && c.from < 5 * 3840 ? { ...c, notes: null } : c)), beats } };
        const played = [...at(strums([0, 2, 4, 6], 0, 2), 1, 100), ...at(strums([0, 2, 4, 6], 5), 13, 100, 5 * 3840)];
        const [within, soon, after] = follow(played, [8, 14.5, 18], 0, [], quiet);
        // Nothing can be heard there, so this is only roughly right.
        expect(Math.abs(within - 11.7)).toBeLessThan(2);
        // At first, any beat of the new bar sounds the same.
        expect(Math.abs(soon - 22.5)).toBeLessThan(1);
        near([after], [28.3]);
    });
    it('goes on through a silence while the strings still ring', () => {
        const { chords, beats } = music.strummed!;
        const quiet = { ...music, strummed: { chords: chords.map(c => (c.from >= 3 * 3840 && c.from < 5 * 3840 ? { ...c, notes: null } : c)), beats } };
        const played = [...at(strums([0, 2, 3, 5, 6, 7], 0, 3), 1, 100), ...at(strums([0, 2, 3, 5, 6, 7], 5), 13, 100, 5 * 3840)].map(n => ({ ...n, rings: true }));
        near(follow(played, [14.5, 18], 0, [], quiet), [22.5, 28.3]);
    });
    it('does not stop after a silence when there is one strum in each bar', () => {
        const { chords, beats } = music.strummed!;
        const quiet = { ...music, strummed: { chords: chords.map(c => (c.from === 3 * 3840 ? { ...c, notes: null } : c)), beats } };
        const played = [...at(strums([0], 0, 3), 1, 110), ...at(strums([0], 4), 1 + 16 * 60 / 110, 110, 4 * 3840)];
        for (const [i, place] of follow(played, [10.6, 11.4, 12.2], 0, [], quiet).entries()) expect(Math.abs(place - [17.6, 19.1, 20.5][i])).toBeLessThan(1);
    });
    it('keeps to the beats after an upbeat of an eighth note', () => {
        const by = 480;
        const { chords } = music.strummed!;
        const shifted: Piece = { ...music, bars: [0, ...music.bars.map(b => b + by)], end: music.end + by, strummed: { chords: [{ from: 0, notes: null }, ...chords.map(c => ({ ...c, from: c.from + by }))], beats: Array(9).fill(960) } };
        const played = at(strums([0, 2, 4, 6]).map(n => ({ ...n, start: n.start + by })), 1, 88, by);
        for (const [i, place] of follow(played, [7, 10, 13, 19], 0, [], shifted).entries()) expect(Math.abs(place - [9.3, 13.7, 18.1, 26.9][i])).toBeLessThan(0.4);
    });
    it('keeps up when the tempo in the score changes', () => {
        const faster = { ...music, tempos: [{ from: 0, tempo: 60 }, { from: 2 * 3840, tempo: 130 }] };
        const played = [...at(strums([0, 2, 4, 6], 0, 2), 1, 60), ...at(strums([0, 2, 4, 6], 2), 9, 130, 2 * 3840)];
        near(follow(played, [5, 12, 16], 0, [], faster), [4, 14.5, 23.2]);
    });
    it('goes straight on when a repeat is left out', () => {
        // The first two bars twice, then the others.
        const { chords, beats } = music.strummed!;
        const long: Piece = { ...music, bars: Array.from({ length: 10 }, (_, i) => i * 3840), end: 10 * 3840, skips: [{ from: 2 * 3840, to: 4 * 3840 }], strummed: { chords: [...chords.slice(0, 2), ...chords.map(c => ({ ...c, from: c.from + 2 * 3840 }))], beats: [...beats, 960, 960] } };
        near(follow(at(strums([0, 2, 4, 6]), 1, 100), [13, 18], 0, [], long), [28, 36.3]);
    });
});

describe('notes to listen for', () => {
    const note = (step: string, octave: number, staff: number, tie = '') =>
        `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>4</duration>${tie && `<tie type="${tie}"/>`}<voice>${staff}</voice><type>whole</type><staff>${staff}</staff>${tie && `<notations><tied type="${tie}"/></notations>`}</note>`;
    const back = '<backup><duration>4</duration></backup>';
    const start = '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>';
    const repeat = '<barline location="right"><repeat direction="backward"/></barline>';
    const bars = [
        start + note('C', 5, 1, 'start') + back + note('C', 3, 2),
        note('C', 5, 1, 'stop') + back + note('G', 2, 2) + repeat,
        note('E', 5, 1) + back + note('A', 2, 2)
    ];
    function readPiece(bars: string[]): Piece {
        const { xml, order } = unfold(`<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${b}</measure>`).join('')}</part></score-partwise>`);
        return pieceOf(alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(xml), new alphaTab.Settings()), order, 100);
    }
    const read = readPiece(bars);

    it('joins tied notes and tells the hands apart', () => {
        const notes = read.notes.map(n => [n.midi, n.start / 3840, n.end / 3840, n.hand]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
        expect(notes).toEqual([[48, 0, 1, 1], [72, 0, 2, 0], [43, 1, 2, 1], [48, 2, 3, 1], [72, 2, 4, 0], [43, 3, 4, 1], [45, 4, 5, 1], [76, 4, 5, 0]]);
    });
    it('knows where a first ending may be left out', () => {
        const ending = (n: string, type: string) => `<barline location="${type === 'start' ? 'left' : 'right'}"><ending number="${n}" type="${type}"/>${n === '1' && type === 'stop' ? '<repeat direction="backward"/>' : ''}</barline>`;
        const long = (attributes = '') => attributes + note('C', 5, 1) + back + note('C', 3, 2);
        const read = readPiece([long(start), long(), ending('1', 'start') + long() + ending('1', 'stop'), ending('2', 'start') + long() + ending('2', 'stop')]);
        expect(read.skips).toEqual([{ from: 2 * 3840, to: 5 * 3840 }, { from: 3 * 3840, to: 5 * 3840 }]);
    });
    it('knows where the last repeat before a da capo may be left out', () => {
        const trio = [start + note('C', 5, 1), '<barline location="left"><repeat direction="forward"/></barline>' + note('E', 5, 1), note('G', 5, 1) + repeat.replace('</barline>', '</barline><direction><direction-type><words>D.C.</words></direction-type><sound dacapo="yes"/></direction>')];
        expect(readPiece(trio).skips).toEqual([{ from: 3 * 3840, to: 5 * 3840 }]);
    });
    it('follows the tempo changes in the score', () => {
        const mark = (tempo: number) => `<direction><direction-type><words>x</words></direction-type><sound tempo="${tempo}"/></direction>`;
        const read = readPiece([start + mark(60) + note('C', 5, 1), mark(90) + note('C', 5, 1)]);
        expect(read.tempos).toEqual([{ from: 0, tempo: 100 }, { from: 3840, tempo: 150 }]);
    });
    it('knows the chords and silences of a piece to strum', () => {
        const wide = (kind: string, fifths: string[]) => fifths.map((n, i) => `<note>${i ? '<chord/>' : ''}<pitch><step>${n}</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>`).join('') + kind;
        const time = '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
        const rest = '<note><rest measure="yes"/><duration>4</duration></note>';
        const source = `<score-partwise><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1">${[time + wide('', ['A', 'C', 'E', 'G']), wide('', ['C', 'E', 'G']), rest].map((b, i) => `<measure number="${i + 1}">${b}</measure>`).join('')}</part></score-partwise>`;
        const strumming = { pattern: 'folk' as const, chords: [{ bar: 0, at: 0, chord: { root: 9, kind: 'minor-seventh' as const } }, { bar: 1, at: 0, chord: { root: 0, kind: 'major' as const } }, { bar: 2, at: 0, chord: null }] };
        const { xml, order } = unfold(arrange(source, 'guitar', 'strum', 0, '', strumming).xml);
        const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(xml), new alphaTab.Settings());
        const { chords, beats } = pieceOf(score, order, 100, true).strummed!;
        // Am7 has all the notes of C, which still is a chord of its own.
        expect(chords).toEqual([{ from: 0, notes: [0, 4, 7, 9] }, { from: 3840, notes: [0, 4, 7] }, { from: 7680, notes: null }]);
        expect(beats).toEqual([960, 960, 960]);
    });
    it('knows where a repeat may be left out', () => expect(read.skips).toEqual([{ from: 2 * 3840, to: 4 * 3840 }]));
});
