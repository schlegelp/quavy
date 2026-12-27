import { beforeEach, expect, it, vi } from 'vitest';

let picked: { uri: string; name: string }[];
const push = vi.fn();
const tell = vi.fn();
const openFiles = vi.fn();
const removePicked = vi.fn();

vi.mock('expo-document-picker', () => ({ getDocumentAsync: async () => ({ canceled: false, assets: picked }) }));
vi.mock('expo-router', () => ({ router: { push } }));
vi.mock('../modules/quavy-engine', () => ({ engine: {} }));
vi.mock('../src/dialogs', () => ({ tell }));
vi.mock('../src/library', () => ({}));
vi.mock('../src/reader', () => ({}));
vi.mock('../src/received', () => ({ openFiles }));
vi.mock('../src/storage', () => ({ storage: { removePicked } }));

beforeEach(() => vi.clearAllMocks());

it('sends a PDF to the screen for scanning, and opens other files', async () => {
    const { importFiles } = await import('../src/actions');
    const [score, one, two] = [
        { uri: 'content://a', name: 'a.mxl' },
        { uri: 'content://docs/x%3A1', name: 'b.pdf' },
        { uri: 'content://c', name: 'c.pdf' }
    ];
    picked = [score, one];
    await importFiles();
    expect(openFiles.mock.lastCall![0]).toEqual([score]);
    // Reading the other file may take a while, and the user may be elsewhere by then.
    expect(push.mock.invocationCallOrder[0]).toBeLessThan(openFiles.mock.invocationCallOrder[0]);
    // The router decodes it once.
    expect(decodeURIComponent(push.mock.lastCall![0].params.pdf)).toBe(one.uri);
    picked = [one, two];
    await importFiles();
    expect(push).toHaveBeenCalledTimes(1);
    expect(tell).toHaveBeenCalledWith('Could not import', 'Please choose one PDF at a time.');
    expect(removePicked).toHaveBeenCalledTimes(2);
});
