/** Listens away from the screen, so that it never makes the scrolling stutter. */
import { ChordFollower } from './chord-follower';
import { Follower, type Heard, type Piece } from './follower';
import { type Practice, Waiter } from './waiter';

/** First the piece, or what to wait for in it, and then only new places when the user moves the score. */
export type ToWorker = { piece: Piece | Practice; rate: number; at: number; sound: MessagePort } | { at: number };
/** "moved" answers a new place. Everything before it was still about the old one. */
export type FromWorker = Heard | 'moved';

const scope = self as unknown as { onmessage: (event: MessageEvent<ToWorker>) => void; postMessage(message: FromWorker): void };
let follower: Follower | ChordFollower | Waiter;
scope.onmessage = ({ data }) => {
    if (!('piece' in data)) {
        follower.goTo(data.at);
        scope.postMessage('moved');
        return;
    }
    const { piece, rate } = data;
    follower = 'steps' in piece ? new Waiter(piece, rate) : new (piece.strummed ? ChordFollower : Follower)(piece, rate);
    follower.goTo(data.at);
    data.sound.onmessage = (event: MessageEvent<Float32Array>) => {
        const heard = follower.push(event.data);
        if (heard) scope.postMessage(heard);
    };
};
