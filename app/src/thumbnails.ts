/** Has the small pictures for "Recently played" drawn. Only a score view can do that, so it happens while one is open anyway. */
import type { FromView, ToView } from '@quavy/score-view/messages';
import { piecesWithCards, readScore, saveThumbnail, versionOf } from './library';

/** Opening the piece on the screen comes first. */
const PAUSE = 1500;

/** Asks for one picture after the other until all are there. Call "stop" when the score view closes, and "receive" with its answers. */
export function createDrawing() {
    let send: ((message: ToView) => void) | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** Until the answer comes. */
    let asked: { id: string; version: number } | null = null;
    /** Pieces that did not work, for example because the phone is full. There is another chance the next time. */
    const failed = new Set<string>();

    async function next() {
        if (!send || asked) return;
        const piece = piecesWithCards().find(p => p.thumbnail === undefined && !p.unread && !failed.has(p.id));
        if (!piece) return;
        const { id, instrument } = piece;
        const question = { id, version: versionOf(id) };
        asked = question;
        const xml = await readScore(id).catch(() => null);
        // Closed meanwhile.
        if (asked !== question) return;
        if (xml === null) {
            asked = null;
            failed.add(id);
            return next();
        }
        send({ type: 'thumbnail', id, xml, instrument });
    }
    const later = () => {
        clearTimeout(timer);
        timer = setTimeout(() => void next(), PAUSE);
    };
    return {
        /** Also for a view that starts again. */
        start(reply: (message: ToView) => void) {
            // The page did not survive the last one, which may be too large for this phone.
            if (asked) failed.add(asked.id);
            asked = null;
            send = reply;
            later();
        },
        receive({ id, picture }: Extract<FromView, { type: 'thumbnail' }>) {
            if (asked?.id !== id) return;
            const { version } = asked;
            asked = null;
            if (picture === null) failed.add(id);
            else
                try {
                    saveThumbnail(id, version, picture);
                } catch {
                    failed.add(id);
                }
            later();
        },
        /** After a change of the score. */
        again: () => send && later(),
        stop() {
            send = asked = null;
            clearTimeout(timer);
        }
    };
}
