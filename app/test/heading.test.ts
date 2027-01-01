import { describe, expect, it } from 'vitest';
import type { TextLine } from '../modules/quavy-engine';
import { namesIn, tempoMarkIn } from '../src/heading';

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
    it('finds a title at the left above a song without staves', () => {
        const lines = [line('Such a Day', 12, 40, 5.8, { left: 2, right: 30 }), line('Words and Music by Ann Lee', 18, 35, 3.6, { left: 2, right: 34 })];
        expect(namesIn({ width: 100, lines, isSheet: true })).toEqual({ title: 'Such a Day', composer: 'Ann Lee' });
        expect(namesIn({ width: 100, lines }).title).toBe('');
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
    it('joins lines of the same print, although some letters are taller', () => {
        expect(names(line('My Heart Will', 30, 20, 6), line('Go On', 30, 13, 5)).title).toBe('My Heart Will Go On');
        expect(names(line('FÜR', 30, 20, 6), line('ELISE', 30, 13, 5)).title).toBe('Für Elise');
        expect(names(line('Les Tendres Plaintes', 30, 20, 2.7), line('Pièces de Clavecin', 30, 16, 2.2)).title).toBe('Les Tendres Plaintes');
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
        for (const title of ['Für Elise', 'English Suite II: Bourrée', 'Piano Sonata', 'Lyric Piece', 'Arrival', 'Music of the Night', 'Allegretto', 'Water Music: Air', 'Musica de Camara', 'No. 5 Mazurka', 'Nr. 1 Der Wanderer', '(Sittin On) The Dock of the Bay', 'Do-Re-Mi', 'Side by Side']) expect(names(line(title, 30, 12, 3)).title).toBe(title);
    });
    it('tells credits apart, also on one line', () => {
        const of = (text: string) => names(line('Home', 30, 16, 3.4), right(text, 8)).composer;
        for (const text of ['Music by Ann Lee, Words by Bo Hill', 'Words by Bo Hill, Music by Ann Lee', 'Music by Ann Lee Arranged by Ed Stone', 'Musik: Ann Lee, Text: Bo Hill', 'Text und Musik: Ann Lee', 'Komp.: Ann Lee', 'Comp. Ann Lee', 'by Ann Lee, arr. Ed Stone', 'Written by ANN LEE', 'Musica di Ann Lee', 'Words andM ic by ANN LEE', 'ic by ANN LEE', 'Music by Ann Lee and Lyrics by Bo Hill', 'Music by Ann Lee / Words by Bo Hill', 'Music by ANN LEE & Lyrics by BO HILL', 'Paroles et Musique de Ann Lee', 'Letra y música de Ann Lee', 'Testo e musica di Ann Lee', 'Text u. Musik: Ann Lee', 'Musik u. Text von Ann Lee', 'Komposition: Ann Lee', 'Ann Lee, arr. Ed Stone', 'Ann Lee arr. Ed Stone', 'Ann Lee (arr. Ed Stone)']) expect(of(text), text).toBe('Ann Lee');
        for (const text of ['Copyright 1920 by G. Schirmer', 'As recorded by ADELE', 'Fingered by Ed Stone', "Arr'd by Ed Stone", 'Arr. Ed Stone', 'Übertragen von Ed Stone', '© 1999 Big Publisher', 'Satz: Ed Stone', 'Transkription: Ed Stone', 'Unbekannt: Ed Stone', 'As played by Ed Stone', 'Made famous by Ed Stone', 'Typeset by Ed Stone', 'Paroles de Bo Hill', 'Concert Version']) expect(of(text), text).toBe('');
        expect(names(line('Home', 30, 16, 3.4), line('The Sound of Music: Act One', 30, 12)).composer).toBe('');
        expect(names(line('Home', 30, 16, 3.4), right('Music by', 10), right('Moderately', 8)).composer).toBe('');
        expect(names(line('Home', 30, 16, 3.4), right('Arranged by', 10), right('ED STONE', 8)).composer).toBe('');
        expect(names(line('Home', 30, 16, 3.4), right('BEETHOVEN', 12), right('arr. by', 10), right('ED STONE', 8)).composer).toBe('Beethoven');
    });
    it('passes over other text at the right edge', () => {
        for (const text of ['Easy Piano', 'Full Score', 'Intermediate', 'Swing', 'Violin', 'From Frozen', 'Op. 9 No. 2', 'BWV 846', 'BWV 1007', 'Anh. 41 (375g)', 'Alto Saxophone', 'Double Bass', 'Late Elementary']) {
            expect(names(line('Home', 30, 16, 3.4), right(text, 14), right('Gabriel Fauré', 8)).composer, text).toBe('Gabriel Fauré');
            expect(names(line('Home', 30, 16, 3.4), right(text, 14)).composer, text).toBe('');
        }
    });
    it('knows many kinds of names', () => {
        const of = (text: string) => names(line('Home', 30, 16, 3.4), right(text, 8)).composer;
        const kept = ["Vincent d'Indy", 'Joaquim dos Santos', 'Cornelis ten Holt', 'Per Nørgård', 'Anh Tran', 'Johann Strauss II', 'S. D. S. & J. Hullah', 'S. Vincent', 'D. Ivanov', 'K. Xavier', 'C. M. von Weber', 'C. M. v. Weber', 'L. v. Beethoven', 'Madonna'];
        for (const name of kept) expect(of(name)).toBe(name);
        expect(of("VINCENT D'INDY")).toBe("Vincent d'Indy");
        expect(of("TURLOUGH O'CAROLAN")).toBe("Turlough O'Carolan");
        for (const text of ['Ann Lee, 2015', 'Ann Lee, Op. 9 No. 2', 'Ann Lee, BWV 846', 'Ann Lee (*1971)', 'Music by Ann Lee, 2015', 'Music by Ann Lee, Op. 9', 'Ann Lee, Hob. XVI:37', 'Ann Lee, BWV 1007', 'ANN LEE BWV 1068', 'Ann Lee, BWV Anh. 114', 'Ann Lee [1810–1849]']) expect(of(text), text).toBe('Ann Lee');
        expect(of('Words and Music by Ann Lee (BMI) and Bo Hill')).toBe('Ann Lee and Bo Hill');
        expect(of('Music by Ann Lee (1900-1980) and Bo Hill')).toBe('Ann Lee and Bo Hill');
    });
    it('is careful with half a title', () => {
        const half = (confidence: number) => names(line('The Old', 24, 14, 3), line('House', 34, 14, 3, { confidence }), right('Ann Lee', 8));
        expect(half(0.9)).toEqual({ title: 'The Old House', composer: 'Ann Lee' });
        expect(half(0.55)).toEqual({ title: '', composer: 'Ann Lee' });
        expect(names(line('Come Fly with', 30, 16, 3), line('Me', 30, 12, 3)).title).toBe('Come Fly with Me');
    });
    it('leaves both empty on a page without a heading', () => {
        const nothing = { title: '', composer: '' };
        expect(names()).toEqual(nothing);
        expect(names(right('17', 6), line('Am', 28, 3, 2), line('8va', 33, 3, 2), line('Op. 16 No. 2', 30, 8, 2), line('cantabile', 30, 4, 1.5), line('TAYLOR', -12, 9, 5))).toEqual(nothing);
        expect(names(line('Home', 30, 16, 3.4, { confidence: 0.55 }))).toEqual(nothing);
        expect(namesIn({ width: 4, lines: [line('PIANO', 2, 9, 8)] })).toEqual(nothing);
    });
});

describe('speed mark above the music', () => {
    /** The staff is 60 wide. */
    const mark = (...lines: [text: string, left: number, above: number, height: number][]) =>
        tempoMarkIn({ width: 60, lines: lines.map(([text, left, above, height]) => ({ text, confidence: 1, left, right: left + text.length * height * 0.5, above, height, slope: 0 })) });
    it('stands above the beginning of the staff', () => {
        expect(mark(['Let It Be', 25, 11, 3], ['Slowly, in 2', 3, 4, 1.4], ['Words by A. Slow', 40, 5, 1.2])).toBe('Slowly, in 2');
        expect(mark(['Andante', 45, 4, 1.4])).toBe('');
    });
    it('is not a title or the name of a book', () => {
        expect(mark(['The Slow Train', 1, 9, 3.4])).toBe('');
        expect(mark(['Fast Car', 1, 7, 3.4], ['Slowly', 3, 3, 1.6])).toBe('Slowly');
        expect(mark(['Easy Pieces for March', 1, 14, 1.4])).toBe('');
    });
    it('can be the title itself', () => {
        expect(mark(['Largo', 27, 9, 3])).toBe('Largo');
        expect(mark(['Waltz', 27, 12, 3], ['of the Flowers', 20, 8, 3])).toBe('');
    });
});
