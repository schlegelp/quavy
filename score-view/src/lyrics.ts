/** Makes the words of a song ready for showing. */
import { all, child, textOf } from './xml';

/** One of several times that a bar is played, counted from 1. */
export interface Pass {
    number: number;
    isLast: boolean;
}

const verseOf = (lyric: Element) => Number(lyric.getAttribute('number')) || 1;

/** The verses that are sung in a pass. The last pass has all that are left, as nobody can see them otherwise. */
function versesIn(verses: number[], pass: Pass): number[] {
    const own = verses.filter(v => (pass.isLast ? v >= pass.number : v === pass.number));
    // Words that are printed only once are for every time.
    return own.length || verses.length > 1 ? own : verses;
}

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
        const goesOn = ['begin', 'middle'].includes(textOf(lyric, 'syllabic'));
        // The last sign has no width, but alphaTab takes it for a high one. So all verses get the same height.
        all(lyric, 'text').at(-1)!.append(`${goesOn ? '-' : ''}\u2060`);
    }
}
