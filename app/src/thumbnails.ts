/** Has the small pictures for "Recently played" drawn. Only a score view can do that, so it happens while one is open anyway. */
import type { FromView, ToView } from '@quavy/score-view/messages';
import { allPieces, readScore, recentlyPlayed, saveThumbnail } from './library';

/** Opening the piece on the screen comes first. */
const PAUSE = 1500;

/** Asks for one picture after the other until all are there. Call "stop" when the score view closes, and "receive" with its answers. */
export function createDrawing() {
    let send: ((message: ToView) => void) | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let asked: { id: string; xml: string } | null = null;
    /** Pieces that did not work, for example because the phone is full. There is another chance the next time. */
    const failed = new Set<string>();

    async function next() {
        const piece = recentlyPlayed(allPieces()).find(p => p.thumbnail === undefined && !p.unread && !failed.has(p.id));
        if (!piece) return;
        const { id, instrument } = piece;
        const xml = await readScore(id).catch(() => null);
        if (!send) return;
        if (xml === null) {
            failed.add(id);
            return next();
        }
        asked = { id, xml };
        send({ type: 'thumbnail', id, xml, instrument });
    }
    const later = () => {
        clearTimeout(timer);
        timer = setTimeout(() => void next(), PAUSE);
    };
    return {
        start(reply: (message: ToView) => void) {
            send = reply;
            later();
        },
        async receive({ id, picture }: Extract<FromView, { type: 'thumbnail' }>) {
            if (asked?.id !== id) return;
            const { xml } = asked;
            asked = null;
            await saveThumbnail(id, xml, picture).catch(() => failed.add(id));
            if (send) later();
        },
        /** After a change of the score. */
        again: () => send && later(),
        stop() {
            send = null;
            clearTimeout(timer);
        }
    };
}
