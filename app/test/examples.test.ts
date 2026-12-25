/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const files = ['april', 'carcassi-study', 'fur-elise', 'greensleeves', 'minuet', 'prelude-c'];

let storage: typeof import('../src/storage.web').storage;

/** Starts the app and returns its pieces, from A to Z. */
async function start() {
    vi.resetModules();
    vi.doMock('../src/storage', () => ({ storage, readPicked: async (uri: string) => new Uint8Array(readFileSync(uri)) }));
    vi.doMock('expo-asset', () => ({ Asset: { fromModule: (name: string) => ({ downloadAsync: async () => ({ name, localUri: `${import.meta.dirname}/../assets/examples/${name}.mxl` }) }) } }));
    for (const name of files) vi.doMock(`../assets/examples/${name}.mxl`, () => ({ default: name }));
    const library = await import('../src/library');
    await library.loadLibrary();
    await (await import('../src/examples')).addNewExamples();
    return { library, titles: library.allPieces().map(p => `${p.title} (${p.instrument})`).sort() };
}

beforeEach(async () => {
    vi.resetModules();
    ({ storage } = await import('../src/storage.web'));
});

describe('example scores', () => {
    it('come with a new library, once', async () => {
        const { library, titles } = await start();
        expect(titles).toHaveLength(6);
        expect(titles).toEqual(expect.arrayContaining(['Greensleeves (guitar)', 'Study in A major, Op. 60 No. 3 (guitar)']));
        library.removePiece(library.allPieces()[0].id);
        expect((await start()).titles).toHaveLength(5);
    });
    it('get to users of an earlier version if they are new', async () => {
        storage.write('examples-added', 'yes');
        expect((await start()).titles).toEqual(['Greensleeves (guitar)', 'Study in A major, Op. 60 No. 3 (guitar)']);
        expect((await start()).titles).toHaveLength(2);
    });
    it('do not come twice when something goes wrong', async () => {
        storage.write('examples-added', '["april","fur');
        expect((await start()).titles).toEqual([]);
        storage.write('examples-added', 'yes');
        const { write } = storage;
        const full = vi.spyOn(storage, 'write').mockImplementation((path, data) => {
            if (path.endsWith('.mxl')) throw new Error('No space left.');
            write(path, data);
        });
        await expect(start()).rejects.toThrow('No space left.');
        full.mockRestore();
        // The one that failed is lost, the other one still comes.
        expect((await start()).titles).toEqual(['Greensleeves (guitar)']);
    });
});
