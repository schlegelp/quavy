/** Small movements, such as from a finger that rests on the screen, change nothing. */
const DOWN = 12;
const UP = 24;

/** Decides when a bar above a list folds away: on the way down it does, and on the way up it comes back. */
export function createFolding() {
    let last = 0;
    /** How far the list has moved in the same direction. */
    let moved = 0;
    let isFolded = false;
    return {
        /** Takes the place of the list, the last possible place, and the height of the bar. Returns whether the bar is folded now. */
        follow(y: number, end: number, height: number): boolean {
            // iPhones let the list swing past its ends and back.
            const at = Math.max(0, Math.min(y, end));
            const by = at - last;
            last = at;
            moved = by * moved > 0 ? moved + by : by || moved;
            // At the top, there would be a gap in its place.
            if (at <= height || moved < -UP) isFolded = false;
            else if (moved > DOWN) isFolded = true;
            return isFolded;
        }
    };
}
