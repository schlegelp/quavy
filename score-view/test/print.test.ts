import { expect, it } from 'vitest';
import { all, child, children } from '../src/xml';
import { load } from './scores';
import { parseScore } from '../src/score';
import { forPaper } from '../src/unfold';
import { bar, piano, play } from './piano';

const whole = bar(play('E5', 8, 1), play('C3', 8, 2));
const barline = (direction: string) => `<barline location="right"><repeat direction="${direction}"/></barline>`;

it('keeps repeat signs for paper, and marks an upbeat', () => {
    const upbeat = play('E5', 2, 1) + '<backup><duration>2</duration></backup>' + play('C3', 2, 2);
    const { doc, bars } = parseScore(forPaper(piano([upbeat, whole, whole + barline('backward')]), 'Andante'));
    expect(bars[0]).toHaveLength(3);
    expect(all(doc.documentElement, 'repeat')).toHaveLength(1);
    expect(bars[0].map(m => m.getAttribute('implicit'))).toEqual(['yes', null, null]);
    expect(bars[0].map(m => m.getAttribute('number'))).toEqual(['0', '1', '2']);
    expect(child(child(bars[0][0], 'direction')!, 'direction-type')!.textContent).toBe('Andante');
});

const marks = (xml: string, name: string) => all(parseScore(xml).doc.documentElement, name);

it('ends an ending whose end is missing, and leaves out those without a number', () => {
    const start = (n: string) => `<barline location="left"><ending number="${n}" type="start"/></barline>`;
    const xml = forPaper(piano([whole, start('1') + whole + barline('backward'), start('2') + whole, whole, start(' ') + whole]));
    expect(marks(xml, 'ending').map(e => `${e.getAttribute('number')} ${e.getAttribute('type')}`)).toEqual(['1 start', '1 stop', '2 start', '2 stop']);
    expect(children(parseScore(xml).bars[0][1], 'barline').at(-1)!.lastElementChild!.tagName).toBe('repeat');
    expect(load(xml).masterBars.map(b => b.alternateEndings)).toEqual([0, 1, 2, 0, 0]);
});
it('keeps the words of a jump', () => {
    const jump = (words: string) => `<direction><direction-type>${words}</direction-type><sound dacapo="yes"/></direction>`;
    const sounds = (words: string) => marks(forPaper(piano([whole + jump(words)])), 'sound').map(s => s.hasAttribute('dacapo'));
    expect(sounds('<words>D.C. al Fine</words>')).toEqual([false]);
    expect(sounds('<segno/>')).toEqual([true]);
    // In front of the last note, because alphaTab loses words after it.
    const [measure] = parseScore(forPaper(piano([jump('<words>Fine</words>') + bar(play('E5', 4, 1) + play('D5', 4, 1), play('C3', 8, 2)) + jump('<words>D.C. al Fine</words>')]))).bars[0];
    const names = children(measure, 'direction').map(d => [d.textContent, d.nextElementSibling!.tagName]);
    expect(names).toEqual([['Fine', 'note'], ['D.C. al Fine', 'note']]);
});
it('writes hyphens, and keeps the verses in order', () => {
    const lyric = (verse: number, text: string, syllabic: string) => `<lyric number="${verse}"><syllabic>${syllabic}</syllabic><text>${text}</text></lyric>`;
    const sung = (pitch: string, words: string) => play(pitch, 4, 1).replace('</note>', `${words}</note>`);
    const xml = forPaper(piano([bar(sung('E5', lyric(2, 'two', 'single')) + sung('F5', lyric(1, 'A', 'begin') + lyric(2, 'x', 'single')), play('C3', 8, 2))]));
    const [first, second] = children(parseScore(xml).bars[0][0], 'note');
    expect(children(first, 'lyric').map(l => l.getAttribute('number'))).toEqual(['1', '2']);
    expect(child(children(second, 'lyric')[0], 'text')!.textContent).toMatch(/^A-/);
});
