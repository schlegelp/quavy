import * as alphaTab from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { unfold } from '../src/unfold';

const forward = '<barline location="left"><repeat direction="forward"/></barline>';
const back = '<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>';
const start = (n: string) => `<barline location="left"><ending number="${n}" type="start"/></barline>`;
const stop = (n: string, repeat = true) =>
    `<barline location="right"><ending number="${n}" type="stop"/>${repeat ? '<repeat direction="backward"/>' : ''}</barline>`;
const score = (...bars: string[]) =>
    `<score-partwise><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${b}</measure>`).join('')}</part></score-partwise>`;
const order = (...bars: string[]) => unfold(score(...bars)).order.map(i => i + 1);

describe('playing order', () => {
    it('leaves music without repeats alone', () => expect(order('', '', '')).toEqual([1, 2, 3]));
    it('repeats from the start', () => expect(order('', back, '')).toEqual([1, 2, 1, 2, 3]));
    it('repeats two sections', () => expect(order('', back, forward, back)).toEqual([1, 2, 1, 2, 3, 4, 3, 4]));
    it('handles a section without a forward sign', () => expect(order('', back, '', back)).toEqual([1, 2, 1, 2, 3, 4, 3, 4]));
    it('repeats a single bar', () => expect(order('', forward + back, '')).toEqual([1, 2, 2, 3]));
    it('plays first and second endings', () =>
        expect(order('', start('1') + stop('1'), start('2') + stop('2', false), '')).toEqual([1, 2, 1, 3, 4]));
    it('handles endings of several bars', () =>
        expect(order('', start('1'), stop('1'), start('2'), stop('2', false), '')).toEqual([1, 2, 3, 1, 4, 5, 6]));
    it('handles endings shared by several passes', () =>
        expect(order('', start('1, 2') + stop('1, 2'), start('3') + stop('3', false))).toEqual([1, 2, 1, 2, 1, 3]));
    it('does not repeat again when the second ending also has a repeat sign', () =>
        expect(order('', start('1') + stop('1'), start('2') + stop('2'), '')).toEqual([1, 2, 1, 3, 4]));
    it('starts a new section after the last ending', () =>
        expect(order('', start('1') + stop('1'), start('2') + stop('2', false), '', back)).toEqual([
            1, 2, 1, 3, 4, 5, 4, 5
        ]));
    it('handles D.C. al Fine without repeating again', () =>
        expect(order('', back, '<sound fine="yes"/>', '<sound dacapo="yes"/>')).toEqual([1, 2, 1, 2, 3, 4, 1, 2, 3]));
    it('takes the last ending after D.C.', () =>
        expect(order('', start('1') + stop('1'), start('2') + stop('2', false), '<sound dacapo="yes"/>')).toEqual([
            1, 2, 1, 3, 4, 1, 3, 4
        ]));
    it('ends an ending without an end mark at its repeat sign, or after one bar', () =>
        expect(order('', start('1') + back, start('2'), '', forward, back, '')).toEqual([1, 2, 1, 3, 4, 5, 6, 5, 6, 7]));
    it('plays an ending without a number', () =>
        expect(order('', start('1') + stop('1'), start(' ') + stop(' ', false), '')).toEqual([1, 2, 1, 3, 4]));
    it('starts a new section within the last ending', () =>
        expect(order('', start('1') + stop('1'), start('2') + forward, stop('2', false), back, '')).toEqual([1, 2, 1, 3, 4, 5, 3, 4, 5, 6]));
    it('finds endings that only another part has', () => {
        const part = (id: number, ...bars: string[]) => `<part id="P${id}">${bars.map(b => `<measure>${b}</measure>`).join('')}</part>`;
        const source = `<score-partwise>${part(1, '', back, '', '')}${part(2, '', start('1') + stop('1'), start('2') + stop('2', false), '')}</score-partwise>`;
        expect(unfold(source).order).toEqual([0, 1, 0, 2, 3]);
    });
    it('handles D.S. al Coda', () =>
        expect(
            order('', '<sound segno="s"/>', '<sound tocoda="c"/>', '<sound dalsegno="s"/>', '<sound coda="c"/>')
        ).toEqual([1, 2, 3, 4, 2, 3, 5]));
});

describe('the shortest way through', () => {
    const shortest = (...bars: string[]) => {
        const { order, hasRepeats } = unfold(score(...bars), undefined, false);
        return [order.map(i => i + 1), hasRepeats];
    };
    it('plays each section once', () => expect(shortest('', back, forward, back)).toEqual([[1, 2, 3, 4], true]));
    it('takes the last ending', () => expect(shortest('', start('1') + stop('1'), start('2') + stop('2', false), '')).toEqual([[1, 3, 4], true]));
    it('leaves out the first ending when the second one is not marked', () => expect(shortest('', start('1') + stop('1'), '', '')).toEqual([[1, 3, 4], true]));
    it('still ends at a Fine in the first ending', () =>
        expect(order('', start('1') + '<sound fine="yes"/>' + stop('1'), '', '<sound dacapo="yes"/>')).toEqual([1, 2, 1, 3, 4, 1, 2]));
    it('takes the last of several endings', () => expect(shortest('', start('1, 2'), stop('1, 2'), start('3') + stop('3', false))).toEqual([[1, 4], true]));
    it('still goes back to where the piece ends', () => {
        expect(shortest('', back, '<sound fine="yes"/>', '<sound dacapo="yes"/>')).toEqual([[1, 2, 3, 4, 1, 2, 3], true]);
        expect(shortest('', '<sound segno="s"/>', '<sound tocoda="c"/>', '<sound dalsegno="s"/>', '<sound coda="c"/>')).toEqual([[1, 2, 3, 4, 2, 3, 5], false]);
    });
    it('leaves out a D.C. that only plays everything again', () => expect(shortest('', '', '<sound dacapo="yes"/>')).toEqual([[1, 2, 3], true]));
    it('changes nothing without repeats', () => expect(shortest('', '')).toEqual([[1, 2], false]));
});

describe('bar numbers', () => {
    const signs = '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
    const rest = (length: number) => `<note><rest/><duration>${length}</duration></note>`;
    const numbers = (names: (string | null)[], first: number) =>
        unfold(`<score-partwise><part id="P1">${names.map((n, i) => `<measure${n === null ? '' : ` number="${n}"`}>${i ? rest(4) : signs + rest(first)}</measure>`).join('')}</part></score-partwise>`).numbers;
    it('takes those in the file', () => expect(numbers(['5', '6', '7'], 4)).toEqual([5, 6, 7]));
    it('does not count an upbeat', () => {
        expect(numbers(['0', '1', '2'], 1)).toEqual([0, 1, 2]);
        expect(numbers(['1', '2', '3'], 1)).toEqual([0, 1, 2]);
        expect(numbers(['X1', '1', '2'], 1)).toEqual([0, 1, 2]);
        expect(numbers([null, null, null], 1)).toEqual([0, 1, 2]);
    });
    it('counts both halves of a divided bar as one', () => expect(numbers(['1', '2', 'X1', '3'], 4)).toEqual([1, 2, 2, 3]));
    it('shows them again in a repeat', () => {
        const { xml } = unfold(score('', back, ''));
        expect([...xml.matchAll(/<measure number="(\d+)"/g)].map(m => Number(m[1]))).toEqual([1, 2, 1, 2, 3]);
    });
});

describe('incomplete scores', () => {
    it('plays the second ending when the repeat sign of the first is missing', () =>
        expect(order('', start('1') + stop('1', false), start('2') + stop('2', false), '')).toEqual([1, 2, 1, 3, 4]));
    it('leaves endings alone that are reached by a jump', () =>
        expect(order('', start('1') + stop('1', false) + '<sound dacapo="yes"/>', start('2') + stop('2', false))).toEqual([1, 2, 1, 3]));
    it('evens out parts of different length', () => {
        const part = (id: string, count: number) => `<part id="${id}">${Array.from({ length: count }, (_, i) => `<measure number="${i + 1}"/>`).join('')}</part>`;
        const { xml, order: played } = unfold(`<score-partwise>${part('P1', 2)}${part('P2', 5)}</score-partwise>`);
        expect(played.length).toBe(5);
        expect(xml.match(/<measure/g)!.length).toBe(10);
    });
    it('marks an upbeat, but not a bar in which one hand is short', () => {
        const note = (length: number, staff: number) => `<note><rest/><duration>${length}</duration><voice>${staff}</voice><staff>${staff}</staff></note>`;
        const both = (upper: number, lower: number) => `${note(upper, 1)}<backup><duration>${upper}</duration></backup>${note(lower, 2)}`;
        const signs = '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves></attributes>';
        const marked = (...bars: string[]) => [...unfold(score(...bars)).xml.matchAll(/<measure[^>]*>/g)].map(m => m[0].includes('implicit="yes"'));
        expect(marked(signs + both(1, 1), both(4, 4), both(3, 3))).toEqual([true, false, true]);
        expect(marked(signs + both(1, 4), both(3, 3), both(4, 4))).toEqual([false, false, false]);
    });
});

describe('written-out score', () => {
    const attributes = (key: number) =>
        `<attributes><divisions>1</divisions><key><fifths>${key}</fifths></key><clef number="1"><sign>G</sign></clef></attributes>`;
    const change = '<attributes><key><fifths>3</fifths></key></attributes>';

    it('restores the key after jumping back past a key change', () => {
        const doc = new DOMParser().parseFromString(
            unfold(score(attributes(0), forward, change, back)).xml,
            'application/xml'
        );
        const bars = [...doc.getElementsByTagName('measure')];
        const key = (i: number) => bars[i].getElementsByTagName('fifths')[0]?.textContent;
        expect(bars.length).toBe(7);
        expect([key(2), key(4), key(5)]).toEqual(['3', '0', '3']);
        expect(bars[4].getElementsByTagName('clef').length).toBe(0);
    });
    it('restores the tempo after jumping back past a tempo change', () => {
        const tempo = (n: number) => `<direction><direction-type><words/></direction-type><sound tempo="${n}"/></direction>`;
        const rest = '<note><rest/><duration>4</duration></note>';
        const { xml } = unfold(score(attributes(0) + tempo(60) + rest, tempo(90) + rest + back));
        const complete = xml.replace('<part ', '<part-list><score-part id="P1"/></part-list><part ');
        const { masterBars } = alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(complete), new alphaTab.Settings());
        expect(masterBars.map(b => b.tempoAutomations[0]?.value)).toEqual([60, 90, 60, 90]);
    });
    it('removes the repeat signs', () => {
        const { xml } = unfold(score('', back));
        expect(xml).not.toMatch(/repeat|barline/);
    });
    it('rejects other files', () => expect(() => unfold('<html/>')).toThrow(/MusicXML/));
});
