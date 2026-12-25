import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Photo } from '../modules/clefcatch-engine';

const xml = '<score-partwise><part id="P1"><measure number="1"/></part></score-partwise>';
const result = { musicXml: xml, seconds: 30, peakMemoryMb: 500 };

let storage: typeof import('../src/storage.web').storage;
let library: typeof import('../src/library');
let reader: typeof import('../src/reader');
/** The readings that were started, each with its end in the hands of the test. */
let started: { photos: Photo[]; done(): void; fail(message: string): void }[];
const startWork = vi.fn();
const endWork = vi.fn();
const stop = vi.fn(() => started.at(-1)!.fail('Reading was stopped.'));

async function restart() {
    vi.resetModules();
    started = [];
    startWork.mockClear();
    endWork.mockClear();
    const read = (photos: Photo[]) =>
        new Promise((done, fail) => started.push({ photos, done: () => done(result), fail: message => fail(new Error(message)) }));
    vi.doMock('../src/storage', () => ({ storage }));
    vi.doMock('../modules/clefcatch-engine', () => ({ engine: { addListener: () => {}, read, stop, startWork, endWork } }));
    vi.doMock('../src/dialogs', () => ({ messageOf: (error: Error) => error.message, tell: vi.fn() }));
    library = await import('../src/library');
    reader = await import('../src/reader');
    await library.loadLibrary();
}

const settle = () => new Promise(done => setTimeout(done, 5));
const find = (id: string) => library.allPieces().find(p => p.id === id);
const add = async (title: string) => {
    const piece = await library.addScan([{ uri: 'data:,photo', turns: 3 }], { title, composer: '', tags: [] });
    void reader.readWaiting();
    await settle();
    return piece.id;
};

beforeEach(async () => {
    vi.resetModules();
    ({ storage } = await import('../src/storage.web'));
    await restart();
});

describe('reading scans in the background', () => {
    it('keeps changes to the details that are made meanwhile', async () => {
        const id = await add('Scan');
        expect(started[0].photos).toEqual([{ uri: `library/${id}/photo-1.jpg`, turns: 3 }]);
        library.changePiece(id, { title: 'Aria', tags: ['slow'] });
        started[0].done();
        await settle();
        expect(find(id)).toMatchObject({ title: 'Aria', tags: ['slow'], scan: { photos: 1, turns: [3], seconds: 30 }, unread: undefined });
        expect(await library.readScore(id)).toBe(xml);
    });
    it('reads one piece at a time, the oldest first', async () => {
        const first = await add('One');
        const second = await add('Two');
        expect(started).toHaveLength(1);
        started[0].fail('No staves were found.');
        await settle();
        expect(find(first)?.unread?.problem).toBe('No staves were found.');
        expect(started).toHaveLength(2);
        started[1].done();
        await settle();
        expect(find(second)?.unread).toBeUndefined();
        // One notification for both, also when the app is no longer on the screen.
        expect([startWork.mock.calls.length, endWork.mock.calls.length]).toEqual([1, 1]);
        void reader.readAgain(first);
        await settle();
        expect(find(first)?.unread?.problem).toBeUndefined();
        started[2].done();
        await settle();
        expect(find(first)?.unread).toBeUndefined();
    });
    it('reports a full phone for each piece and can try again', async () => {
        const first = await add('One');
        const second = await add('Two');
        const write = vi.spyOn(storage, 'write').mockImplementation(() => {
            throw new Error('No space left.');
        });
        started[0].done();
        await settle();
        expect([find(first)?.unread?.problem, find(second)?.unread?.problem]).toEqual(['No space left.', 'No space left.']);
        write.mockRestore();
        void reader.readAgain(second);
        await settle();
        started[1].done();
        await settle();
        expect(find(second)?.unread).toBeUndefined();
        expect(endWork).toHaveBeenCalledTimes(2);
    });
    it('goes on with the next piece when the current one is deleted', async () => {
        const first = await add('One');
        await add('Two');
        library.removePiece(first);
        reader.stopReading(first);
        await settle();
        expect(storage.folders('library')).toHaveLength(1);
        expect(started).toHaveLength(2);
    });
    it('starts again after the app was closed, but not for ever', async () => {
        const id = await add('Scan');
        await restart();
        void reader.readWaiting();
        await settle();
        expect(started).toHaveLength(1);
        await restart();
        void reader.readWaiting();
        await settle();
        expect(started).toHaveLength(0);
        expect(find(id)?.unread?.problem).toContain('closed');
    });
});
