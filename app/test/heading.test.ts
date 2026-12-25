import { describe, expect, it } from 'vitest';
import type { TextLine } from '../modules/clefcatch-engine';
import { namesIn } from '../src/heading';

/** A line on a staff that is 60 long, placed by its middle. */
const line = (text: string, middle: number, above: number, height = 1.5, more: Partial<TextLine> = {}): TextLine => {
    const half = (text.length * height * 0.45) / 2;
    return { text, confidence: 0.95, left: middle - half, right: middle + half, above, height, slope: 0, ...more };
};
/** A line that ends at the right edge, or at "end". */
const right = (text: string, above: number, end = 60, height = 1.5) => line(text, end - (text.length * height * 0.45) / 2, above, height);
const names = (...lines: TextLine[]) => namesIn({ width: 60, lines });

describe('title and composer above the music', () => {
    it('finds a plain heading', () => {
        const found = names(line('12', 1, 15, 1), line('Les Matelots', 30, 14, 2.4), line('Voice and Piano', 30, 11, 1.8), line('Théophile Gautier', 6, 9), right('Gabriel Fauré (1845-1924)', 9), right('Op. 2, No. 2', 7), line('Allegro', 4, 3, 1.8));
        expect(found).toEqual({ title: 'Les Matelots', composer: 'Gabriel Fauré' });
    });
    it('tidies names in capitals', () => {
        expect(names(line("MARINER'S GREETING.", 30, 12, 3), right('F.C. FÜCHS.', 8))).toEqual({ title: "Mariner's Greeting", composer: 'F. C. Füchs' });
        expect(names(line('SONATA III', 30, 12, 3), right('L.VAN BEETHOVEN', 8)).title).toBe('Sonata III');
        expect(names(line('Sonate', 30, 12, 3), right('L.VAN BEETHOVEN', 8)).composer).toBe('L. van Beethoven');
        expect(names(line('Song', 30, 12, 3), right('Music by ANN McDOWELL', 8)).composer).toBe('Ann McDowell');
    });
    it('joins long titles, but leaves out subtitles', () => {
        expect(names(line('THE OLD HOUSE', 30, 16, 3.2), line('BY THE RIVER', 30, 12, 3.1)).title).toBe('The Old House By The River');
        expect(names(line('La Bayadère', 30, 16, 3.2), line('Variation de Nikya', 30, 13, 2.4)).title).toBe('La Bayadère');
    });
    it('follows credits over several lines and leaves out the arranger', () => {
        const title = line('Home', 30, 16, 3.4);
        expect(names(title, right('Words & Music by Ann Lee, Bo Hill,', 10), right('Cy Moss & Di Ford', 8.5), right('Arr.: Ed Stone', 7)).composer).toBe('Ann Lee, Bo Hill, Cy Moss & Di Ford');
        expect(names(title, right('Words and Music by', 10), right('ANN-MARIE LEE', 8.5), right('and BO HILL', 7)).composer).toBe('Ann-Marie Lee and Bo Hill');
        expect(names(title, line('Words by GEORGE COOPER', 10, 9), right('Music by A. MURIO', 8.5), line('Italian version by E. SEBASTIANI', 10, 7)).composer).toBe('A. Murio');
        expect(names(title, right('"Guglielmo Tell" by ROSSINI.', 8)).composer).toBe('Rossini');
        expect(names(title, line('arr. by Ed Stone', 50, 8)).composer).toBe('');
    });
    it('joins the pieces of one printed line, also when it is tilted', () => {
        const pieces = [line('L. van', 48, 8, 1.6, { left: 46, right: 50, slope: 0.1 }), line('Beethoven', 55, 7.3, 1.6, { left: 51, right: 60, slope: 0.1 })];
        expect(names(line('Sonatine', 30, 12, 3), ...pieces).composer).toBe('L. van Beethoven');
    });
    it('is not confused by titles that look like something else', () => {
        for (const title of ['Für Elise', 'English Suite II: Bourrée', 'Piano Sonata', 'Lyric Piece', 'Arrival', 'Music of the Night', 'Allegretto']) expect(names(line(title, 30, 12, 3)).title).toBe(title);
    });
    it('leaves both empty on a page without a heading', () => {
        const nothing = { title: '', composer: '' };
        expect(names()).toEqual(nothing);
        expect(names(right('17', 6), line('Am', 28, 3, 2), line('8va', 33, 3, 2), line('cantabile', 30, 4, 1.5), line('TAYLOR', -12, 9, 5))).toEqual(nothing);
        expect(names(line('Home', 30, 16, 3.4, { confidence: 0.55 }))).toEqual(nothing);
        expect(namesIn({ width: 4, lines: [line('PIANO', 2, 9, 8)] })).toEqual(nothing);
    });
});
