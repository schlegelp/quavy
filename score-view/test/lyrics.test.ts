import { describe, expect, it } from 'vitest';
import { unfold } from '../src/unfold';
import { all, textOf } from '../src/xml';

const word = (text: string, verse: number, syllabic = 'single') => `<lyric number="${verse}"><syllabic>${syllabic}</syllabic><text>${text}</text></lyric>`;
const bar = (lyrics: string, sign = '') => `<measure><note><rest/><duration>4</duration>${lyrics}</note>${sign}</measure>`;
const back = '<barline location="right"><repeat direction="backward"/></barline>';
/** The words of each bar as shown, with the line that they are on. */
const shown = (bars: string[], withRepeats = true) => {
    const { xml } = unfold(`<score-partwise><part id="P1">${bars.join('')}</part></score-partwise>`, undefined, withRepeats);
    return all(new DOMParser().parseFromString(xml, 'application/xml').documentElement, 'measure').map(m => all(m, 'lyric').map(l => `${l.getAttribute('number')}${textOf(l, 'text')}`.replace('\u2060', '')).join(' '));
};

describe('lyrics', () => {
    it('has the words of one verse for each time', () => expect(shown([bar(word('one', 1) + word('two', 2), back)])).toEqual(['1one', '1two']));
    it('has all verses in bars that are played only once', () => {
        const verses = word('one', 1) + word('two', 2);
        expect(shown([bar(verses)])).toEqual(['1one 2two']);
        expect(shown([bar(verses, back)], false)).toEqual(['1one 2two']);
    });
    it('shows the last time what would not be seen otherwise', () => expect(shown([bar(word('one', 1) + word('two', 2) + word('three', 3), back)])).toEqual(['1one', '1two 2three']));
    it('repeats words that are printed once', () => expect(shown([bar(word('all', 1), back)])).toEqual(['1all', '1all']));
    it('begins again after the last verse', () => {
        const capo = '<direction><direction-type><words>D.C.</words></direction-type><sound dacapo="yes"/></direction>';
        expect(shown([bar(word('one', 1) + word('two', 2), back), bar('', capo)]).map(t => t.trim())).toEqual(['1one', '1two', '', '1one', '']);
    });
    it('does not show words of the second verse the first time', () => {
        expect(shown([bar(word('one', 1) + word('two', 2)), bar(word('more', 2), back)])).toEqual(['1one', '', '1two', '1more']);
    });
    it('keeps a verse in its line', () => expect(shown([bar(word('one', 1) + word('two', 2)), bar(word('more', 2))])).toEqual(['1one 2two', '1 2more']));
    it('has the first verse on top, whatever the order in the file', () => expect(shown([bar(word('two', 2) + word('one', 1))])).toEqual(['1one 2two']));
    it('understands other names of verses', () => {
        const named = (number: string, text: string) => word(text, 1).replace('number="1"', `number="${number}"`);
        expect(shown([bar(named('part1verse2', 'two') + named('part1verse1', 'one'), back)])).toEqual(['1one', '1two']);
        expect(shown([bar(named('verse', 'one') + named('chorus', 'two'))])).toEqual(['1one 2two']);
    });
    it('leaves out lines without words', () => expect(shown([bar(`${word('one', 1)}<lyric number="2"><extend type="stop"/></lyric>`)])).toEqual(['1one']));
    it('adds the hyphens', () => expect(shown([bar(word('morn', 1, 'begin')) + bar(word('ing', 1, 'end'))])).toEqual(['1morn-', '1ing']));
});
