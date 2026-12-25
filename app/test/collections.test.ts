import { writeMxl } from '@clefcatch/score-view/musicxml';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const score = writeMxl('<score-partwise><part id="P1"><measure number="1"/></part></score-partwise>');

let storage: typeof import('../src/storage.web').storage;
let library: typeof import('../src/library');
let collections: typeof import('../src/collections');

/** Starts the app again. The files stay. */
async function restart() {
    vi.resetModules();
    vi.doMock('../src/storage', () => ({ storage }));
    library = await import('../src/library');
    collections = await import('../src/collections');
    await collections.loadCollections();
    await library.loadLibrary();
}
const groups = () => Object.fromEntries(library.allPieces().map(p => [p.title, p.collections]));

beforeEach(async () => {
    vi.resetModules();
    ({ storage } = await import('../src/storage.web'));
    await restart();
});

describe('collections', () => {
    it('are kept after a restart, also when they are empty', async () => {
        const piece = library.addPiece(score, 'Aria.mxl');
        collections.addCollection('Christmas');
        collections.putInCollection(piece.id, collections.addCollection('Lessons'), true);
        await restart();
        expect(collections.allNames().sort()).toEqual(['Christmas', 'Lessons']);
        expect(groups()).toEqual({ Aria: ['Lessons'] });
    });
    it('use the existing one when only capitals, accents or spaces differ', () => {
        collections.addCollection('Études');
        expect(collections.addCollection('  etudes ')).toBe('Études');
        expect(collections.allNames()).toEqual(['Études']);
    });
    it('can be renamed, and become one when the new name exists', async () => {
        const a = library.addPiece(score, 'A.mxl', ['Lessons', 'Old']);
        library.addPiece(score, 'B.mxl', ['Old']);
        expect(collections.renameCollection('Old', 'old')).toBe('old');
        expect(collections.renameCollection('old', 'LESSONS')).toBe('Lessons');
        await restart();
        expect(groups()).toEqual({ A: ['Lessons'], B: ['Lessons'] });
        expect(collections.allNames()).toEqual(['Lessons']);
        collections.putInCollection(a.id, 'Lessons', false);
        collections.removeCollection('Lessons');
        expect(groups()).toEqual({ A: [], B: [] });
        expect(collections.allNames()).toEqual([]);
        expect(library.allPieces()).toHaveLength(2);
    });
    it('keep the order that the user has chosen', async () => {
        const [a, b, c, d] = ['A', 'B', 'C', 'D'].map(title => library.addPiece(score, `${title}.mxl`, title === 'D' ? [] : ['Concert']));
        // Opened, so that they don't come first as new pieces.
        for (const { id } of [a, b, c, d]) library.changePiece(id, { lastOpened: '2026-01-01' });
        const titles = (name = 'Concert') => collections.piecesIn(name).map(p => p.title).join('');
        expect(titles()).toBe('ABC');
        collections.arrange('Concert', [c.id, a.id, b.id]);
        collections.putInCollection(d.id, 'Concert', true);
        await restart();
        expect(titles()).toBe('CABD');
        collections.putInCollection(c.id, 'Concert', false);
        collections.putInCollection(c.id, 'Concert', true);
        expect(titles()).toBe('CABD');
        library.removePiece(b.id);
        collections.renameCollection('Concert', 'Recital');
        await restart();
        expect(titles('Recital')).toBe('CAD');
        expect(collections.allNames()).toEqual(['Recital']);
        collections.arrange('Recital');
        expect(titles('Recital')).toBe('ACD');
    });
    it('keep their order when renaming fails halfway, and when a scan is made again', async () => {
        const [a, b, c] = ['A', 'B', 'C'].map(title => library.addPiece(score, `${title}.mxl`, ['Concert']));
        collections.arrange('Concert', [c.id, a.id, b.id]);
        const write = storage.write;
        const full = vi.spyOn(storage, 'write').mockImplementation((path, data) => {
            if (path.includes(b.id)) throw new Error('No space left.');
            write(path, data);
        });
        expect(() => collections.renameCollection('Concert', 'Recital')).toThrow('No space');
        full.mockRestore();
        collections.renameCollection('Concert', 'Recital');
        const again = library.addPiece(score, 'C again.mxl', ['Recital']);
        collections.replaceInOrders(c.id, again.id);
        library.removePiece(c.id);
        await restart();
        expect(collections.piecesIn('Recital').map(p => p.title)).toEqual(['C again', 'A', 'B']);
        expect(collections.allNames()).toEqual(['Recital']);
    });
    it('stay when their last piece is taken out, and go from A to Z without an order', () => {
        const [b, a] = ['B', 'A'].map(title => library.addPiece(score, `${title}.mxl`, ['Old tag']));
        collections.listAll();
        expect(collections.piecesIn('Old tag')).toEqual([a, b]);
        for (const { id } of [a, b]) collections.putInCollection(id, 'Old tag', false);
        expect(collections.allNames()).toEqual(['Old tag']);
    });
    it('are not written over when the list cannot be read', async () => {
        const [a, b] = ['A', 'B'].map(title => library.addPiece(score, `${title}.mxl`, ['Concert']));
        collections.arrange('Concert', [b.id, a.id]);
        const { read } = storage;
        const broken = vi.spyOn(storage, 'read').mockImplementation(path => (path === 'collections.json' ? Promise.reject(new Error('Busy.')) : read(path)));
        await restart();
        collections.listAll();
        broken.mockRestore();
        await restart();
        expect(collections.piecesIn('Concert').map(p => p.title)).toEqual(['B', 'A']);
    });
    it('can be read from the first version of the list', async () => {
        storage.write('collections.json', '["Christmas"]');
        await restart();
        expect(collections.allNames()).toEqual(['Christmas']);
    });
    it('take over the tags from before', async () => {
        const piece = library.addPiece(score, 'Aria.mxl');
        storage.write(`library/${piece.id}/details.json`, JSON.stringify({ title: 'Aria', composer: '', added: '2026-01-01', tags: ['slow', 'baroque'] }));
        await restart();
        expect(groups()).toEqual({ Aria: ['slow', 'baroque'] });
        library.changePiece(piece.id, { favourite: true });
        await restart();
        expect(library.allPieces()[0]).toMatchObject({ collections: ['slow', 'baroque'], favourite: true });
        expect(library.allPieces()[0]).not.toHaveProperty('tags');
    });
});
