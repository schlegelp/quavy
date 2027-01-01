import { beforeEach, expect, it, vi } from 'vitest';

let picked: { uri: string; name: string }[];
const push = vi.fn();
const tell = vi.fn();
const openFiles = vi.fn();
const removePicked = vi.fn();
const ask = vi.fn();
const shareFile = vi.fn();
const readScore = vi.fn();
const keep = vi.fn();

vi.mock('expo-document-picker', () => ({ getDocumentAsync: async () => ({ canceled: false, assets: picked }) }));
vi.mock('expo-router', () => ({ router: { push } }));
vi.mock('../modules/quavy-engine', () => ({ engine: {} }));
vi.mock('../src/dialogs', () => ({ tell, ask, messageOf: String }));
vi.mock('../src/library', () => ({ fileNameFor: (title: string) => title, readScoreFile: async () => 'score', readScore: (id: string) => readScore(id), keep }));
vi.mock('../src/reader', () => ({}));
vi.mock('../src/received', () => ({ openFiles }));

beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    ask.mockResolvedValue(true);
    const { storage } = await import('../src/storage.web');
    vi.doMock('../src/storage', () => ({ shareFile, storage: { ...storage, removePicked } }));
});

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

it('reminds of copyright once before scanning, also from a PDF', async () => {
    const { importFiles, startScan } = await import('../src/actions');
    picked = [{ uri: 'content://b', name: 'b.pdf' }];
    ask.mockResolvedValue(false);
    await startScan();
    await importFiles();
    // Nothing happens, and it asks again the next time.
    expect(ask).toHaveBeenCalledTimes(2);
    expect(push).not.toHaveBeenCalled();
    expect(removePicked).toHaveBeenCalledWith('content://b');
    ask.mockResolvedValue(true);
    await importFiles();
    await startScan();
    expect(ask).toHaveBeenCalledTimes(3);
    expect(push).toHaveBeenCalledTimes(2);
});

it('reminds separately before scanning and before sharing, but not for music files', async () => {
    const { importFiles, sharePiece, startScan } = await import('../src/actions');
    picked = [{ uri: 'content://a', name: 'a.mxl' }];
    await importFiles();
    expect(ask).not.toHaveBeenCalled();
    await startScan();
    for (let i = 0; i < 2; i++) await sharePiece({ id: '1', title: 'April' } as Parameters<typeof sharePiece>[0]);
    expect(ask.mock.calls.map(call => call[0])).toEqual(['Before you scan', 'Before you share']);
    expect(shareFile).toHaveBeenCalledTimes(2);
});

it('scans even if the phone is too full to remember the reminder', async () => {
    const { storage } = await import('../src/storage');
    storage.write = () => {
        throw new Error('No space left');
    };
    const { startScan } = await import('../src/actions');
    await startScan();
    expect(push).toHaveBeenCalledWith('/scan');
});

it('offers a look at uncertain notes before printing', async () => {
    const { printPiece } = await import('../src/actions');
    const piece = { id: 'a1' } as Parameters<typeof printPiece>[0];
    readScore.mockResolvedValue('<part id="P1"><measure/></part>');
    await printPiece(piece);
    expect(ask).not.toHaveBeenCalled();
    expect(push.mock.lastCall![0]).toEqual({ pathname: '/print/[id]', params: { id: 'a1' } });
    readScore.mockResolvedValue('<part id="P1"><measure/><measure><!-- uncertain --></measure></part>');
    ask.mockResolvedValue(false);
    await printPiece(piece);
    expect(ask.mock.lastCall![1]).toContain('one note');
    expect(keep).toHaveBeenCalledWith('a1');
    expect(push.mock.lastCall![0]).toEqual({ pathname: '/correct/[id]', params: { id: 'a1', bar: '1' } });
    ask.mockResolvedValue(true);
    await printPiece(piece);
    expect(push.mock.lastCall![0].pathname).toBe('/print/[id]');
});

it('shows the tips for photos until they have been closed once', async () => {
    const { photoTips } = await import('../src/reminders');
    expect(photoTips.areNew()).toBe(true);
    // Agreeing to the reminder of copyright is something else.
    const { startScan } = await import('../src/actions');
    await startScan();
    expect(photoTips.areNew()).toBe(true);
    photoTips.markSeen();
    expect(photoTips.areNew()).toBe(false);
});
