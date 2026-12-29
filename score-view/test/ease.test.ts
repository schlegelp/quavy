import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { barLength, type Event, isRest, midiOf, readBar, staffOf } from '../src/bar';
import { chooseNotes, ease } from '../src/ease';
import type { Easing } from '../src/messages';
import { readMusicXml } from '../src/musicxml';
import { parseScore } from '../src/score';
import { all, children } from '../src/xml';
import { bar, piano, play, read } from './piano';
import { load } from './scores';

const asWritten: Easing = { reach: null, notes: null, rhythm: 'all' };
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
    it('counts what the hand still holds, but lets go of a bass far below', () => {
        expect(pick({ struck: [57, 60, 64], held: [72], others: [48], reach: 12, notes: 3 })).toEqual([64, 69]);
        expect(pick({ isLeft: true, struck: [60, 64, 67], held: [36], others: [76], reach: 12 })).toEqual([60, 64, 67]);
    });
});

describe('making a piano piece easier', () => {
    it('changes nothing if everything fits', () => {
        const { changed, bars } = ease(piano([bar(tune, play('C3 G3', 8, 2))]), { reach: 12, notes: 3, rhythm: 'beat' });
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
    it('takes over the speed mark of a scan', () => expect(ease(piano([bar(tune, play('C3', 8, 2))]), asWritten, 'Allegro').xml).toContain('>Allegro</words>'));
});

const folder = '../app/assets/examples';
const examples = readdirSync(folder).filter(f => f.endsWith('.mxl') && !/carcassi|greensleeves/.test(f));
// All 48 together take too long, so each value comes up at least once.
const all48: Easing[] = [11, 12, 14, null].flatMap(reach => [2, 3, 4, null].flatMap(notes => (['all', 'beat', 'main'] as const).map(rhythm => ({ reach, notes, rhythm }))));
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
        const { xml } = ease(source, { reach: 11, notes: 2, rhythm: 'main' });
        expect(load(xml).masterBars).toHaveLength(load(source).masterBars.length);
    });
});
