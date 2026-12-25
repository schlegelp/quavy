/** Runs the follower away from the screen, so that listening never makes the scrolling stutter. */
import { ChordFollower } from './chord-follower';
import { Follower, type Heard, type Piece } from './follower';

export type ToWorker = { piece: Piece; rate: number; at: number; sound: MessagePort };

const scope = self as unknown as { onmessage: (event: MessageEvent<ToWorker>) => void; postMessage(heard: Heard): void };
scope.onmessage = ({ data }) => {
    const follower = new (data.piece.isStrummed ? ChordFollower : Follower)(data.piece, data.rate);
    follower.goTo(data.at);
    data.sound.onmessage = (event: MessageEvent<Float32Array>) => {
        const heard = follower.push(event.data);
        if (heard) scope.postMessage(heard);
    };
};
