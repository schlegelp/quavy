/** Swiping to the left or right to get to the next tab. */

/** Rows that scroll sideways themselves take over after about 8, so they come first. A list takes over as early when it moves up or down. */
const MIN_START = 12;
/** From here on, it is meant. Counted after the start. */
const MIN_SWIPE = 40;

interface Movement {
    dx: number;
    dy: number;
    numberActiveTouches: number;
}

export const isSideways = ({ dx, dy, numberActiveTouches }: Movement) => numberActiveTouches === 1 && Math.abs(dx) > MIN_START && Math.abs(dx) > 2 * Math.abs(dy);

/** The tab that a swipe leads to, or null. A finger that moves to the left brings in what is on the right. In some languages, the first tab is on the right. */
export function tabAfter(tabs: readonly string[], current: string, dx: number, isRightToLeft: boolean): string | null {
    if (Math.abs(dx) < MIN_SWIPE) return null;
    return tabs[tabs.indexOf(current) + (dx < 0 !== isRightToLeft ? 1 : -1)] ?? null;
}

/** What needs the touches for itself at the moment, such as an open menu. */
const pauses = new Set<object>();

/** Until the function that it returns is called. */
export function pauseSwipes() {
    const pause = {};
    pauses.add(pause);
    return () => void pauses.delete(pause);
}

export const canSwipe = () => pauses.size === 0;
