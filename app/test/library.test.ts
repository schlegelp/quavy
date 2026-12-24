import { writeMxl } from '@clefcatch/score-view/musicxml';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const xml = (title: string, composer = '') =>
    `<score-partwise><work><work-title>${title}</work-title></work><identification><creator type="composer">${composer}</creator></identification><part id="P1"><measure number="1"/></part></score-partwise>`;
const file = (title: string, composer?: string) => writeMxl(xml(title, composer));

let storage: typeof import('../src/storage.web').storage;
let library: typeof import('../src/library');

/** Starts the library again, as after closing the app. The files stay. */
async function restart() {
    vi.resetModules();
    vi.doMock('../src/storage', () => ({ storage }));
    library = await import('../src/library');
}

beforeEach(async () => {
    vi.resetModules();
    ({ storage } = await import('../src/storage.web'));
    await restart();
});

describe('library', () => {
    it('keeps pieces and changes after a restart', async () => {
        const piece = library.addPiece(file('Aria', 'Bach'), 'x.mxl');
        library.changePiece(piece.id, { tags: ['slow'] });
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
    it('uses the file name when the score has no title', async () => {
        const { addPiece } = library;
        expect(addPiece(file(''), 'My_Little_Tune.musicxml').title).toBe('My Little Tune');
    });
    it('stores nothing when the file is not a score', async () => {
        const { addPiece } = library;
        expect(() => addPiece(new TextEncoder().encode('hello'), 'a.txt')).toThrow('not a MusicXML');
        expect(storage.folders('library')).toEqual([]);
    });
    it('searches all words, ignoring accents and case, most recent first', async () => {
        const { search } = library;
        const piece = (id: string, title: string, added: string, tags: string[] = []) => ({ id, title, composer: 'Fauré', tags, added });
        const all = [piece('1', 'Élégie', '2026-01-01', ['cello']), piece('2', 'Pavane', '2026-02-01')];
        expect(search(all, '').map(p => p.id)).toEqual(['2', '1']);
        expect(search(all, 'elegie FAURE').map(p => p.id)).toEqual(['1']);
        expect(search(all, 'cello pavane')).toEqual([]);
    });
    it('makes safe file names', async () => {
        const { fileNameFor } = library;
        expect(fileNameFor('Sonata: 1/2 "Moonlight"?')).toBe('Sonata 1 2 Moonlight.mxl');
        expect(fileNameFor('../')).toBe('Score.mxl');
    });
});
