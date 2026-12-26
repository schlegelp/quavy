import { writeMxl } from '@quavy/score-view/musicxml';
import { beforeEach, expect, it, vi } from 'vitest';

const score = (title: string) => writeMxl(`<score-partwise><work><work-title>${title}</work-title></work><part id="P1"><measure number="1"/></part></score-partwise>`);
const files: Record<string, Uint8Array> = { aria: score('Aria'), waltz: score(''), notes: new TextEncoder().encode('hello') };

let waiting: { uri: string; name: string; size: number; failure?: string }[];
let arrive: () => unknown;
let library: typeof import('../src/library');
const ask = vi.fn(async (..._: string[]) => true);
const tell = vi.fn(async (..._: string[]) => {});
const push = vi.fn();
const file = (uri: string, name: string, size = -1) => ({ uri, name, size });

/** Starts the app with these files, and waits until it has dealt with them. */
async function start(...some: typeof waiting) {
    waiting = some;
    const { watchForFiles } = await import('../src/received');
    watchForFiles();
    await arrive();
}

beforeEach(async () => {
    vi.resetModules();
    for (const mock of [ask, tell, push]) mock.mockClear();
    const { storage } = await import('../src/storage.web');
    vi.doMock('../src/storage', () => ({ storage, readPicked: async (uri: string) => files[uri] ?? Promise.reject(new Error('Gone.')) }));
    vi.doMock('../src/dialogs', () => ({ messageOf: (error: Error) => error.message, ask, tell }));
    vi.doMock('expo-router', () => ({ router: { push } }));
    vi.doMock('../modules/quavy-engine', () => ({
        engine: { addListener: (_: string, listener: () => unknown) => (arrive = listener), takeReceived: async () => waiting.splice(0) }
    }));
    library = await import('../src/library');
});

it('asks before adding a file, and then opens the piece', async () => {
    await start(file('aria', 'x.mxl'));
    expect(ask.mock.calls).toEqual([['Add this piece to your library?', 'Aria', 'Add']]);
    const [piece] = library.allPieces();
    expect(push).toHaveBeenCalledWith(`/piece/${piece.id}`);
    // Later, while the app is open.
    ask.mockResolvedValueOnce(false);
    waiting = [file('waltz', 'My_Waltz.mxl')];
    await arrive();
    expect(ask.mock.lastCall![1]).toBe('My Waltz');
    expect(library.allPieces()).toHaveLength(1);
});

it('adds what it can from several files', async () => {
    await start(file('aria', 'a.mxl'), file('notes', 'notes.bin'), file('waltz', 'b.mxl'), file('aria', 'film.bin', 3e9), file('lost', ''));
    expect(tell.mock.calls).toEqual([
        ['Could not open', 'notes.bin: This is not a MusicXML score.\n\nfilm.bin: This file is too large.\n\nGone.'],
        ['Added to your library', 'The 2 new pieces are at the top of the list.']
    ]);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(library.allPieces().map(p => p.title)).toEqual(['Aria', 'b']);
    expect(push).not.toHaveBeenCalled();
});

it('says why a file could not be fetched', async () => {
    await start({ ...file('lost', 'a.mxl'), failure: 'You are offline.' });
    expect(tell.mock.calls).toEqual([['Could not open', 'a.mxl: You are offline.']]);
    expect(ask).not.toHaveBeenCalled();
});

it('does nothing without files', async () => {
    await start();
    expect([ask, tell, push].flatMap(mock => mock.mock.calls)).toEqual([]);
});

it('says which pieces could not be saved, and leaves nothing of them behind', async () => {
    const { storage } = await import('../src/storage');
    const { write } = storage;
    // The second piece finds the phone full after its score was written.
    let details = 0;
    const full = vi.spyOn(storage, 'write').mockImplementation((path, data) => {
        if (path.endsWith('details.json') && ++details === 2) throw new Error('No space left.');
        write(path, data);
    });
    await start(file('aria', 'a.mxl'), file('waltz', 'b.mxl'), file('waltz', 'c.mxl'));
    full.mockRestore();
    expect(tell.mock.calls).toEqual([
        ['Could not add', 'b: No space left.'],
        ['Added to your library', 'The 2 new pieces are at the top of the list.']
    ]);
    expect(storage.folders('library')).toHaveLength(2);
});
