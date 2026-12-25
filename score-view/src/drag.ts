/** Moving the score with a finger: it stays under the finger, glides on when it is let go, and comes to rest at a good place. */

/** What moves, from the first movement of the finger until it has come to rest. All places are in pixels, and grow with the music. */
export interface Track {
    from: number;
    least: number;
    most: number;
    /** The good place that is closest. */
    restAt(place: number): number;
    onMove(place: number): void;
    onRest(place: number): void;
}

/** Less than this is a tap. */
const THRESHOLD = 10;
/** How long a glide takes to lose most of its speed, in milliseconds. */
const GLIDE = 220;
/** Only the last movements before letting go count for the speed, in milliseconds. */
const RECENT = 100;

export interface Finger {
    x: number;
    y: number;
    /** In milliseconds. */
    at: number;
}

/** "begin" is called once it is clear that this is no tap. It answers null if nothing can be moved now. */
export function createDrag(axis: () => 'x' | 'y', begin: () => Track | null) {
    let track: Track | null = null;
    let place = 0;
    /** Where it glides to, or null while the finger holds it. */
    let target: number | null = null;
    let first: Finger | null = null;
    let recent: Finger[] = [];
    let isTap = true;

    const moveTo = (next: number) => {
        place = Math.max(track!.least, Math.min(track!.most, next));
        track!.onMove(place);
    };
    /** Stops at once, where the glide would have ended. */
    const finish = () => {
        first = null;
        if (!track) return;
        const done = track;
        const end = target ?? done.restAt(place);
        track = target = null;
        done.onMove(end);
        done.onRest(end);
    };
    return {
        finish,
        /** False after the finger has moved the score or stopped it. Then a click means nothing. */
        isTap: () => isTap,
        down(finger: Finger) {
            isTap = !track;
            target = null;
            first = finger;
            recent = [finger];
        },
        /** Returns whether the finger moves the score. */
        move(finger: Finger): boolean {
            if (!first) return false;
            if (!track) {
                const [along, across] = axis() === 'x' ? [finger.x - first.x, finger.y - first.y] : [finger.y - first.y, finger.x - first.x];
                if (Math.abs(along) < THRESHOLD || Math.abs(along) < Math.abs(across)) return false;
                track = begin();
                if (!track) {
                    first = null;
                    return false;
                }
                isTap = false;
                place = track.from;
                // Go on from here, so that it does not start with a leap.
                recent = [finger];
                return true;
            }
            const last = recent.at(-1)!;
            recent = [...recent.filter(f => finger.at - f.at <= RECENT), finger];
            moveTo(place - (finger[axis()] - last[axis()]));
            return true;
        },
        up(at: number) {
            first = null;
            if (!track) return;
            const moves = recent.filter(f => at - f.at <= RECENT);
            const [a, b] = [moves[0], moves.at(-1)];
            const speed = a && b!.at > a.at ? (b![axis()] - a[axis()]) / (b!.at - a.at) : 0;
            target = track.restAt(Math.max(track.least, Math.min(track.most, place - speed * GLIDE)));
        },
        /** Glides on for some milliseconds. */
        step(passed: number) {
            if (!track || target === null) return;
            const rest = (place - target) * Math.exp(-passed / GLIDE);
            if (Math.abs(rest) < 1) finish();
            else {
                place = target + rest;
                track.onMove(place);
            }
        }
    };
}
