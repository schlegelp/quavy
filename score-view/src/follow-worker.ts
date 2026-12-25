/** Runs the follower away from the screen, so that listening never makes the scrolling stutter. */
import { ChordFollower } from './chord-follower';
import { Follower, type Heard, type Piece } from './follower';

/** First the piece, and then only new places when the user moves the score. */
export type ToWorker = { piece: Piece; rate: number; at: number; sound: MessagePort } | { at: number };
/** "moved" answers a new place. Everything before it was still about the old one. */
export type FromWorker = Heard | 'moved';

const scope = self as unknown as { onmessage: (event: MessageEvent<ToWorker>) => void; postMessage(message: FromWorker): void };
let follower: Follower | ChordFollower;
scope.onmessage = ({ data }) => {
    if (!('piece' in data)) {
        follower.goTo(data.at);
        scope.postMessage('moved');
        return;
    }
    follower = new (data.piece.strummed ? ChordFollower : Follower)(data.piece, data.rate);
    follower.goTo(data.at);
    data.sound.onmessage = (event: MessageEvent<Float32Array>) => {
        const heard = follower.push(event.data);
        if (heard) scope.postMessage(heard);
    };
};
