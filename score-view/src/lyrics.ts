/** The words of a song, one syllable below each note. */
import { insert } from './bar';
import { timeOf } from './signs';
import { all, child, children, make, textOf } from './xml';

export interface Word {
    text: string;
    /** Whether the word goes on with the next syllable. */
    goesOn: boolean;
}

export const verseOf = (lyric: Element) => Number(lyric.getAttribute('number')) || 1;
const goesOn = (lyric: Element) => ['begin', 'middle'].includes(textOf(lyric, 'syllabic'));

/** The words below a note, by verse. A line that only shows how long a word is held has no text. */
export const wordsOf = (note: Element) => new Map<number, Word>(children(note, 'lyric').filter(l => child(l, 'text')).map(l => [verseOf(l), { text: children(l, 'text').map(t => t.textContent).join(' '), goesOn: goesOn(l) }]));

/** A word as it is typed and shown: a hyphen at its end joins it to the next syllable. */
export const wordText = (word?: Word | null) => (word ? word.text + (word.goesOn ? '-' : '') : '');

const lyricOf = (note: Element, verse: number) => children(note, 'lyric').find(l => verseOf(l) === verse);

/** Writes a word below a note, or removes it. */
export function setWord(note: Element, verse: number, word: Word | null) {
    const old = lyricOf(note, verse);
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

/** Writes whether a word began before. "isOpen" tells whether the syllable before it goes on. */
export function connect(note: Element, verse: number, isOpen: boolean) {
    const lyric = lyricOf(note, verse);
    if (!lyric || !child(lyric, 'text')) return;
    const wanted = isOpen ? (goesOn(lyric) ? 'middle' : 'end') : goesOn(lyric) ? 'begin' : 'single';
    child(lyric, 'syllabic')?.remove();
    lyric.prepend(make(lyric, 'syllabic', wanted));
}

/** What the user typed, as syllables. A hyphen joins two of them. If one note had several of them before, such as "che il", it keeps as many. */
export function syllablesIn(typed: string, before?: Word | null): Word[] {
    const parts = (text: string) => [...text.matchAll(/([^\s-]+)[^\S\n]*(-?)/g)].map(([, syllable, hyphen]) => ({ text: syllable, goesOn: !!hyphen }));
    const words = parts(typed);
    if (words.length < 2 || words.length > parts(before?.text ?? '').length) return words;
    return [{ text: typed.trim().replace(/\s*-+$/, ''), goesOn: words.at(-1)!.goesOn }];
}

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

/** For each bar as it is played, the verses to show: each time, a repeated bar has the words of another one. "order" has the bars in the order they are played. */
export function versesShown(measures: Element[], order: number[]): number[][] {
    const times = measures.map((_, bar) => order.filter(b => b === bar).length);
    const own = measures.map(m => versesIn([m]));
    // Neighbouring bars that are played equally often belong together.
    const together: Set<number>[] = [];
    for (const [bar, verses] of own.entries()) {
        together.push(bar && times[bar] === times[bar - 1] ? together[bar - 1] : new Set());
        for (const verse of verses) together[bar].add(verse);
    }
    return order.map((bar, at) => {
        const verses = versesOfTime([...together[bar]].sort((a, b) => a - b), timeOf(order, at), !order.includes(bar, at + 1));
        // Words that are printed only once are for every time.
        return own[bar].length === 1 && own[bar][0] === 1 && !verses.includes(1) ? own[bar] : verses;
    });
}

function versesOfTime(verses: number[], time: number, isLast: boolean): number[] {
    if (verses.length < 2) return verses;
    // The last time has all that are left, as nobody can see them otherwise.
    const wanted = verses.filter(v => (isLast ? v >= time : v === time));
    // After the last verse, as in "da capo", singers begin with the first one again.
    return wanted.length || time <= verses.at(-1)! ? wanted : [verses[(time - 1) % verses.length]];
}

/** Has no width, but alphaTab takes it for a high letter. */
const LYRIC_END = '\u2060';

/** Whether a text that alphaTab drew is a word of a song. */
export const isLyric = (text: string) => text.endsWith(LYRIC_END);

/**
 * Leaves the words of these verses, each in a line of its own. alphaTab leaves out
 * hyphens. It draws each verse directly below the one before, so that verses with few
 * letters stand higher, and it takes the verse that comes first in the file as the top one.
 */
export function showLyrics(measure: Element, verses: number[]) {
    if (!measure.getElementsByTagName('lyric').length) return;
    for (const note of children(measure, 'note')) {
        const lyrics = children(note, 'lyric');
        for (const lyric of lyrics) lyric.remove();
        const byLine = verses.map(v => lyrics.find(l => verseOf(l) === v && child(l, 'text')));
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
