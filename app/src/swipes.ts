/** Swiping to the left or right to get to the next tab. */
import { useEffect } from 'react';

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

/** The tab that a swipe leads to, or null. A finger that moves to the left brings in what is on the right. */
export function tabAfter(tabs: readonly string[], current: string, dx: number): string | null {
    if (Math.abs(dx) < MIN_SWIPE) return null;
    return tabs[tabs.indexOf(current) + (dx < 0 ? 1 : -1)] ?? null;
}

let dialogs = 0;

/** For dialogs and menus. Their touches also reach the screen behind them. */
export function usePausedSwipes() {
    useEffect(() => {
        dialogs++;
        return () => void dialogs--;
    }, []);
}

export const canSwipe = () => dialogs === 0;
