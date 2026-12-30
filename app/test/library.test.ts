import { defaultSettings } from '@quavy/score-view/messages';
import { writeMxl } from '@quavy/score-view/musicxml';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const xml = (title: string, composer = '') =>
    `<score-partwise><work><work-title>${title}</work-title></work><identification><creator type="composer">${composer}</creator></identification><part id="P1"><measure number="1"/></part></score-partwise>`;
const file = (title: string, composer?: string) => writeMxl(xml(title, composer));

/** A piece without a file. */
const piece = (title: string, more: object = {}) => ({ id: title, title, composer: '', instrument: 'piano' as const, collections: [] as string[], added: '2026-01-01', ...more });

let storage: typeof import('../src/storage.web').storage;
let library: typeof import('../src/library');
let sorting: typeof import('../src/sorting');

/** Starts the library again, as after closing the app. The files stay. */
async function restart() {
    vi.resetModules();
    vi.doMock('../src/storage', () => ({ storage }));
    library = await import('../src/library');
    sorting = await import('../src/sorting');
}

beforeEach(async () => {
    vi.resetModules();
    ({ storage } = await import('../src/storage.web'));
    await restart();
});

describe('library', () => {
    it('keeps pieces and changes after a restart', async () => {
        const piece = library.addPiece(file('Aria', 'Bach'), 'x.mxl');
        library.changePiece(piece.id, { collections: ['Slow'] });
        await restart();
        await library.loadLibrary();
        expect(storage.folders('library')).toEqual([piece.id]);
        expect(await library.readScore(piece.id)).toBe(xml('Aria', 'Bach'));
        library.removePiece(piece.id);
        expect(storage.folders('library')).toEqual([]);
    });
    it('rebuilds damaged details from the score', async () => {
        const piece = library.addPiece(file('Aria', 'Bach'), 'x.mxl');
        await restart();
        storage.write(`library/${piece.id}/details.json`, '{"title": "Ar');
        await library.loadLibrary();
        const details = JSON.parse(new TextDecoder().decode((await storage.read(`library/${piece.id}/details.json`))!));
        expect(details).toMatchObject({ title: 'Aria', composer: 'Bach' });
    });
    it('still knows that a piece was corrected when the phone was full at first', async () => {
        const piece = library.addPiece(file('Aria'), 'x.mxl');
        const write = storage.write;
        const full = vi.spyOn(storage, 'write').mockImplementation((path, data) => {
            if (path.endsWith('details.json')) throw new Error('No space left.');
            write(path, data);
        });
        await expect(library.saveScore(piece.id, xml('Aria', 'Bach'))).rejects.toThrow('No space');
        full.mockRestore();
        await library.saveScore(piece.id, xml('Aria', 'Bach'));
        await restart();
        await library.loadLibrary();
        expect(library.allPieces()[0].corrected).toBe(true);
        await library.restoreOriginal(piece.id);
        expect(await library.readScore(piece.id)).toBe(xml('Aria'));
    });
    it('keeps an arrangement as a new piece, and leaves the original as it is', async () => {
        const original = library.addPiece(file('Aria', 'Bach'), 'x.mxl', ['Slow']);
        const added = library.addVersion(original, 'Aria (guitar)', 'guitar', xml('Aria'), { ...defaultSettings, tempo: 70, strings: 'steel' });
        await restart();
        await library.loadLibrary();
        expect(library.allPieces()).toHaveLength(2);
        expect(library.findPiece(original.id)).toEqual(original);
        expect(await library.readScore(original.id)).toBe(xml('Aria', 'Bach'));
        expect(library.findPiece(added.id)).toMatchObject({ title: 'Aria (guitar)', composer: 'Bach', instrument: 'guitar', collections: ['Slow'], settings: { tempo: 70, strings: 'steel' } });
    });
    it('uses the file name when the score has no title', async () => {
        const { addPiece } = library;
        expect(addPiece(file(''), 'My_Little_Tune.musicxml').title).toBe('My Little Tune');
    });
    it('stores nothing when the file is not a score', async () => {
        const { addPiece } = library;
        expect(() => addPiece(new TextEncoder().encode('hello'), 'a.txt')).toThrow('not a MusicXML');
        expect(storage.folders('library')).toEqual([]);
    });
    it('searches all words, ignoring accents and case', async () => {
        const { search } = library;
        const all = [piece('Pavane', { id: '1', composer: 'Fauré' }), piece('Élégie', { id: '2', composer: 'Fauré', collections: ['Cello'] })];
        expect(search(all, '').map(p => p.id)).toEqual(['1', '2']);
        expect(search(all, 'elegie FAURE').map(p => p.id)).toEqual(['2']);
        expect(search(all, 'cello pavane')).toEqual([]);
    });
    it('puts scans without a score and new pieces first, then goes from A to Z', async () => {
        const { recentlyPlayed } = library;
        const now = new Date().toISOString();
        const all = [piece('No. 10', {}), piece('No. 9', { lastOpened: '2026-02-01' }), piece('Aria', { added: now, lastOpened: now }), piece('New', { added: now }), piece('Scan', { unread: { tries: 0 } })];
        for (const by of ['title', 'composer'] as const) {
            const [first, ...rest] = sorting.groupPieces(all, by);
            expect(first).toMatchObject({ name: 'New', pieces: [{ title: 'Scan' }, { title: 'New' }] });
            expect(rest.flatMap(g => g.pieces.map(p => p.title))).toEqual(['Aria', 'No. 9', 'No. 10']);
        }
        expect(recentlyPlayed(all).map(p => p.title)).toEqual(['Aria', 'No. 9']);
    });
    it('groups by the first letter of the title or of the surname', () => {
        const all = [piece('Élégie', { composer: 'Gabriel Fauré' }), piece('“Etude”', { composer: '' }), piece('25 Studies', { composer: 'Carcassi, Matteo' }), piece('Minuet', { composer: 'J. S. Bach' }), piece('Für Elise', { composer: 'Ludwig van Beethoven' }), piece('Air', { composer: 'Johann Sebastian Bach' })];
        const groups = (by: 'title' | 'composer') => sorting.groupPieces(all, by).map(g => [g.name, ...g.pieces.map(p => p.title)].join(' | '));
        expect(groups('title')).toEqual(['# | 25 Studies', 'A | Air', 'E | Élégie | “Etude”', 'F | Für Elise', 'M | Minuet']);
        expect(groups('composer')).toEqual(['B | Air | Minuet | Für Elise', 'C | 25 Studies', 'F | Élégie', 'No composer | “Etude”']);
    });
    it.each([
        ['J.S.Bach', 'Bach'],
        ['Johann Strauss II', 'Strauss'],
        ['Fernando Sor (1778–1839)', 'Sor'],
        ['Franz Schubert 1797-1828', 'Schubert'],
        ['Words and music by Ann Smith and Bo Jones', 'Smith'],
        ['Bach, Johann Sebastian', 'Bach'],
        ['J. S. Bach, arranged by Francisco Tárrega', 'Bach'],
        ['J. S. Bach arr. Andrés Segovia', 'Bach'],
        ['J. S. Bach BWV 999', 'Bach'],
        ['John Adams b. 1947', 'Adams'],
        ['Music by Ann Smith, arr. by Bo Jones', 'Smith'],
        ['Words by Ann Smith, music by Bo Jones', 'Jones'],
        ['Words and Music: Ann Smith', 'Smith'],
        ['Text und Musik von Ann Smith', 'Smith'],
        ['Paroles et musique : Ann Smith', 'Smith'],
        ['by Ann Smith', 'Smith'],
        ['Arr. Ann Smith', 'Smith'],
        ['Ludwig van Beethoven', 'Beethoven'],
        ['Traditional', 'Traditional'],
        ['Traditional, arr. Ann Smith', 'Traditional'],
        ['Trad.', 'Trad'],
        ['(Traditional)', 'Traditional'],
        ['J. S. Bach – arr. Segovia', 'Bach'],
        ['J. S. Bach †1750', 'Bach'],
        ['John Dowland ca. 1600', 'Dowland'],
        ['Min-Sung Kim', 'Kim'],
        ['Ann Smith, sung by Bo Jones', 'Smith'],
        ['Dieterich Buxtehude BuxWV 149', 'Buxtehude'],
        ['Maroon 5', 'Maroon'],
        ['Johann Strauss (Sohn)', 'Strauss'],
        ['Johann Strauss jun.', 'Strauss'],
        ['Ann Smith - Bo Jones', 'Smith'],
        ['Camille Saint-Saëns', 'Saint-Saëns'],
        ['久石譲', '久石譲'],
        [' ', '']
    ])('sorts %s under %s', (composer, surname) => expect(sorting.surnameOf(composer)).toBe(surname));
    it('ignores quotation marks in favourites and collections too', () => {
        expect(['Fugue', '“Etude”', '(Untitled)', 'Air'].map(title => piece(title)).sort(library.byTitle).map(p => p.title)).toEqual(['Air', '“Etude”', 'Fugue', '(Untitled)']);
    });
    it.each(['title', 'composer'] as const)('sorts a new scan by %s, although nothing is known about it yet', async by => {
        // As on the scan screen, where nothing has been typed.
        const scan = await library.addScan([{ uri: 'data:,photo', turns: 0 }], { title: undefined, composer: undefined, instrument: 'piano', collections: [] });
        expect(scan.composer).toBe('');
        expect(scan.automatic).toEqual(['title', 'composer']);
        expect(sorting.groupPieces([piece('Air'), scan], by).map(group => group.name)).toEqual(['New', by === 'title' ? 'A' : 'No composer']);
    });
    it('remembers how to sort', async () => {
        expect(storage.readTextNow('sorting')).toBeNull();
        sorting.chooseSorting('composer');
        expect(storage.readTextNow('sorting')).toBe('composer');
    });
    it('makes safe file names', async () => {
        const { fileNameFor } = library;
        expect(fileNameFor('Sonata: 1/2 "Moonlight"?')).toBe('Sonata 1 2 Moonlight.mxl');
        expect(fileNameFor('../')).toBe('Score.mxl');
    });
});
