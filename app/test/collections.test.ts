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
