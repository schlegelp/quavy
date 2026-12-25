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
