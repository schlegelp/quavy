import type { ToView } from '@quavy/score-view/messages';
import { writeMxl } from '@quavy/score-view/musicxml';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const xml = (title: string) => `<score-partwise><work><work-title>${title}</work-title></work><part id="P1"><measure number="1"/></part></score-partwise>`;
let library: typeof import('../src/library');
let thumbnails: typeof import('../src/thumbnails');

beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    const { storage } = await import('../src/storage.web');
    vi.doMock('../src/storage', () => ({ storage }));
    library = await import('../src/library');
    thumbnails = await import('../src/thumbnails');
    await library.loadLibrary();
});
afterEach(() => void vi.useRealTimers());

function add(title: string, lastOpened?: string, instrument: 'piano' | 'guitar' = 'piano') {
    const { id } = library.addScore({ title, composer: '', instrument, mxl: writeMxl(xml(title)) });
    if (lastOpened) library.changePiece(id, { lastOpened });
    return id;
}
const wait = () => vi.advanceTimersByTimeAsync(2000);

/** A score view that answers with the title. */
function open(onAsk = () => Promise.resolve()) {
    const drawing = thumbnails.createDrawing();
    const asked: string[] = [];
    drawing.start(async (message: ToView) => {
        if (message.type !== 'thumbnail') return;
        asked.push(message.id);
        await onAsk();
        await drawing.receive({ type: 'thumbnail', id: message.id, picture: /<work-title>(.*?)</.exec(message.xml)![1] });
    });
    return { drawing, asked };
}
const picture = (id: string) => library.findPiece(id)?.thumbnail?.picture;

it('draws what was played last, one after the other, and each only once', async () => {
    const [a, b, never] = [add('A', '2026-01-01T00:00:00.000Z'), add('B', '2026-01-02T00:00:00.000Z'), add('C')];
    const { drawing, asked } = open();
    await wait();
    await wait();
    await wait();
    expect(asked).toEqual([b, a]);
    expect([a, b, never].map(picture)).toEqual(['A', 'B', undefined]);
    drawing.stop();
    const again = open();
    await wait();
    expect(again.asked).toEqual([]);
});
it('draws a corrected piece again', async () => {
    const a = add('A', '2026-01-01T00:00:00.000Z');
    const { drawing } = open();
    await wait();
    await library.saveScore(a, xml('New'));
    expect(picture(a)).toBeUndefined();
    drawing.again();
    await wait();
    expect(picture(a)).toBe('New');
    await library.restoreOriginal(a);
    expect(picture(a)).toBeUndefined();
});
it('draws a piece again for another instrument', async () => {
    const a = add('A', '2026-01-01T00:00:00.000Z');
    const { drawing } = open();
    await wait();
    library.changePiece(a, { instrument: 'piano' });
    expect(picture(a)).toBe('A');
    library.changePiece(a, { instrument: 'guitar' });
    expect(picture(a)).toBeUndefined();
    drawing.stop();
});
it('does not keep a picture if the score has changed meanwhile', async () => {
    const a = add('A', '2026-01-01T00:00:00.000Z');
    const { drawing } = open(() => library.saveScore(a, xml('New')));
    await vi.advanceTimersByTimeAsync(1600);
    expect(picture(a)).toBeUndefined();
    drawing.stop();
});
it('has a picture drawn again if the drawing has changed, or did not work', async () => {
    const a = add('A', '2026-01-01T00:00:00.000Z');
    const drawing = thumbnails.createDrawing();
    drawing.start(message => message.type === 'thumbnail' && drawing.receive({ type: 'thumbnail', id: a, picture: null }));
    await wait();
    drawing.stop();
    expect(picture(a)).toBeUndefined();
    open();
    await wait();
    expect(picture(a)).toBe('A');
    const { storage } = await import('../src/storage');
    const details = JSON.parse(storage.readTextNow(`library/${a}/details.json`)!);
    storage.write(`library/${a}/details.json`, JSON.stringify({ ...details, thumbnail: { picture: 'old', drawing: 0 } }));
    vi.resetModules();
    library = await import('../src/library');
    await library.loadLibrary();
    expect(library.findPiece(a)).toMatchObject({ title: 'A' });
    expect(picture(a)).toBeUndefined();
});
it('keeps pictures only of what was played recently', async () => {
    const ids = Array.from({ length: 11 }, (_, i) => add(`P${i}`, `2026-01-${10 + i}T00:00:00.000Z`));
    library.changePiece(ids[0], { lastOpened: '2026-02-01T00:00:00.000Z' });
    open();
    await wait();
    expect(picture(ids[0])).toBe('P0');
    library.changePiece(ids[0], { lastOpened: '2026-01-01T00:00:00.000Z' });
    await wait();
    expect(picture(ids[10])).toBe('P10');
    expect(picture(ids[0])).toBeUndefined();
});
it('keeps those of each instrument, for when the library shows only one', async () => {
    const guitar = add('G', '2026-01-01T00:00:00.000Z', 'guitar');
    for (let i = 0; i < 10; i++) library.saveThumbnail(add(`P${i}`, '2026-01-02T00:00:00.000Z'), 1, 'P');
    open();
    await wait();
    expect(picture(guitar)).toBe('G');
});
it('does not ask again for a piece that made the page crash', async () => {
    const [a, b] = [add('A', '2026-01-02T00:00:00.000Z'), add('B', '2026-01-01T00:00:00.000Z')];
    const drawing = thumbnails.createDrawing();
    const asked: string[] = [];
    const reply = (message: ToView) => void (message.type === 'thumbnail' && asked.push(message.id));
    drawing.start(reply);
    await wait();
    drawing.start(reply);
    await wait();
    expect(asked).toEqual([a, b]);
    drawing.stop();
});
it('stops when the score view closes', async () => {
    add('A', '2026-01-01T00:00:00.000Z');
    const { drawing, asked } = open();
    drawing.stop();
    await wait();
    expect(asked).toEqual([]);
});
