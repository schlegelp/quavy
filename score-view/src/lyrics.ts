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

/** The words below a note, by verse. */
export const wordsOf = (note: Element) => new Map<number, Word>(children(note, 'lyric').map(l => [verseOf(l), { text: children(l, 'text').map(t => t.textContent).join(' '), goesOn: goesOn(l) }]));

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
    if (!lyric) return false;
    const wanted = isOpen ? (goesOn(lyric) ? 'middle' : 'end') : goesOn(lyric) ? 'begin' : 'single';
    if (textOf(lyric, 'syllabic') === wanted) return false;
    child(lyric, 'syllabic')?.remove();
    lyric.prepend(make(lyric, 'syllabic', wanted));
    return true;
}

/** What the user typed, as syllables. A hyphen joins two of them. */
export const syllablesIn = (text: string): Word[] => [...text.matchAll(/([^\s-]+)[^\S\n]*(-?)/g)].map(([, syllable, hyphen]) => ({ text: syllable, goesOn: !!hyphen }));

/** The verses that are sung in a pass. The last pass has all that are left, as nobody can see them otherwise. */
function versesIn(verses: number[], pass: Pass): number[] {
    const own = verses.filter(v => (pass.isLast ? v >= pass.number : v === pass.number));
    // Words that are printed only once are for every time.
    return own.length || verses.length > 1 ? own : verses;
}

/** Has no width, but alphaTab takes it for a high letter. */
export const LYRIC_END = '\u2060';

/** alphaTab leaves out hyphens, and draws each verse directly below the one before, so that verses with few letters stand higher. */
export function showLyrics(measure: Element, pass: Pass | null = null) {
    const lyrics = all(measure, 'lyric');
    if (!lyrics.length) return;
    const verses = [...new Set(lyrics.map(verseOf))].sort((a, b) => a - b);
    const shown = pass ? versesIn(verses, pass) : verses;
    for (const lyric of lyrics) {
        const line = shown.indexOf(verseOf(lyric));
        const text = child(lyric, 'text');
        if (line < 0 || !text) {
            lyric.remove();
            continue;
        }
        lyric.setAttribute('number', String(line + 1));
        // So all verses get the same height.
        all(lyric, 'text').at(-1)!.append(`${goesOn(lyric) ? '-' : ''}${LYRIC_END}`);
    }
}
