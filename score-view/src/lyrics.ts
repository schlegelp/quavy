/** The words of a song, one syllable below each note. */
import { insert } from './bar';
import { all, child, children, make, textOf } from './xml';

export interface Word {
    text: string;
    /** Whether the word goes on with the next syllable. */
    goesOn: boolean;
}

/** One of several times that a bar is played, counted from 1. */
export interface Pass {
    number: number;
    isLast: boolean;
}

export const verseOf = (lyric: Element) => Number(lyric.getAttribute('number')) || 1;
const goesOn = (lyric: Element) => ['begin', 'middle'].includes(textOf(lyric, 'syllabic'));

/** The words below a note, by verse. A line that only shows how long a word is held has no text. */
export const wordsOf = (note: Element) => new Map<number, Word>(children(note, 'lyric').filter(l => child(l, 'text')).map(l => [verseOf(l), { text: children(l, 'text').map(t => t.textContent).join(' '), goesOn: goesOn(l) }]));

/** Writes a word below a note, or removes it. */
export function setWord(note: Element, verse: number, word: Word | null) {
    const old = children(note, 'lyric').find(l => verseOf(l) === verse);
    if (!word) {
        old?.remove();
        return;
    }
    const lyric = make(note, 'lyric');
    lyric.setAttribute('number', String(verse));
    lyric.append(make(lyric, 'syllabic', word.goesOn ? 'begin' : 'single'), make(lyric, 'text', word.text));
    if (old) old.replaceWith(lyric);
    else insert(note, lyric);
}

/** Writes whether a word began before. "isOpen" tells whether the syllable before it goes on. Returns false if that was so already. */
export function connect(note: Element, verse: number, isOpen: boolean): boolean {
    const lyric = children(note, 'lyric').find(l => verseOf(l) === verse);
    if (!lyric || !child(lyric, 'text')) return false;
    const wanted = isOpen ? (goesOn(lyric) ? 'middle' : 'end') : goesOn(lyric) ? 'begin' : 'single';
    if (textOf(lyric, 'syllabic') === wanted) return false;
    child(lyric, 'syllabic')?.remove();
    lyric.prepend(make(lyric, 'syllabic', wanted));
    return true;
}

/** What the user typed, as syllables. A hyphen joins two of them. */
export const syllablesIn = (text: string): Word[] => [...text.matchAll(/([^\s-]+)[^\S\n]*(-?)/g)].map(([, syllable, hyphen]) => ({ text: syllable, goesOn: !!hyphen }));

/** MusicXML allows any name for a verse. Gives them numbers from 1. */
export function numberVerses(part: Element) {
    const lyrics = all(part, 'lyric');
    const names = [...new Set(lyrics.map(l => l.getAttribute('number') ?? '1'))];
    if (names.every(name => /^[1-9]\d?$/.test(name))) return;
    // Such as "part1verse2".
    const ends = names.map(name => Number(/\d+$/.exec(name)?.[0]));
    const order = new Set(ends).size === names.length && ends.every(Boolean) ? [...names].sort((a, b) => ends[names.indexOf(a)] - ends[names.indexOf(b)]) : names;
    for (const lyric of lyrics) lyric.setAttribute('number', String(order.indexOf(lyric.getAttribute('number') ?? '1') + 1));
}

export const versesIn = (measures: Element[]) => [...new Set(measures.flatMap(m => all(m, 'lyric')).filter(l => child(l, 'text')).map(verseOf))].sort((a, b) => a - b);

/** The verses to show in a pass, of those that the repeated bars have. */
export function versesFor(verses: number[], pass: Pass): number[] {
    if (verses.length < 2) return verses;
    // The last pass has all that are left, as nobody can see them otherwise.
    const own = verses.filter(v => (pass.isLast ? v >= pass.number : v === pass.number));
    // After the last verse, as in "da capo", singers begin with the first one again.
    return own.length || pass.number <= verses.at(-1)! ? own : [verses[(pass.number - 1) % verses.length]];
}

/** Has no width, but alphaTab takes it for a high letter. */
export const LYRIC_END = '\u2060';

/**
 * Leaves the words of these verses, each in a line of its own. alphaTab leaves out
 * hyphens. It draws each verse directly below the one before, so that verses with few
 * letters stand higher, and it takes the verse that comes first in the file as the top one.
 */
export function showLyrics(measure: Element, verses: number[]) {
    const own = versesIn([measure]);
    // Words that are printed only once are for every time.
    const shown = own.length === 1 && own[0] === 1 && !verses.includes(1) ? own : verses;
    for (const note of children(measure, 'note')) {
        const lyrics = children(note, 'lyric');
        for (const lyric of lyrics) lyric.remove();
        const byLine = shown.map(v => lyrics.find(l => verseOf(l) === v && child(l, 'text')));
        for (const [line, found] of byLine.slice(0, byLine.findLastIndex(l => l) + 1).entries()) {
            const lyric = found ?? make(note, 'lyric');
            if (!found) lyric.append(make(lyric, 'text'));
            lyric.setAttribute('number', String(line + 1));
            // So all verses get the same height.
            all(lyric, 'text').at(-1)!.append(`${goesOn(lyric) ? '-' : ''}${LYRIC_END}`);
            insert(note, lyric);
        }
    }
}
