/** Works out on which string and fret to play each note of a guitar or ukulele piece. */

export interface Position {
    /** Counted from 1, which is the string on the top line of the tablature. */
    string: number;
    fret: number;
}

/** The fingers reach this many frets without moving the hand. */
const REACH = 3;
const LAST_FRET = 19;
/** Enough to find a good way through. More only costs time. */
const MOST_CHOICES = 24;

interface Choice {
    /** One per note, or null for a note that cannot be played together with the others. */
    positions: (Position | null)[];
    /** The lowest fret that is pressed, or null with only open strings. */
    hand: number | null;
    cost: number;
}

/** All ways to play these notes at once, the easiest first. */
function choicesFor(notes: number[], tuning: number[]): Choice[] {
    const found: Choice[] = [];
    const positions: (Position | null)[] = [];
    const used = new Set<number>();
    const add = () => {
        const pressed = positions.flatMap(p => (p?.fret ? [p.fret] : []));
        const hand = pressed.length ? Math.min(...pressed) : null;
        const stretch = pressed.length ? Math.max(...pressed) - hand! : 0;
        const missing = positions.filter(p => !p).length;
        // Low positions are easier to read and play. Beyond the reach of the hand it soon gets impossible.
        const cost = missing * 1000 + (hand ?? 0) * 0.6 + pressed.length * 0.3 + stretch * 0.5 + Math.max(0, stretch - REACH) * 20;
        found.push({ positions: [...positions], hand, cost });
    };
    const place = (i: number) => {
        if (i === notes.length) return add();
        let isPlaced = false;
        for (const [s, open] of tuning.entries()) {
            const fret = notes[i] - open;
            if (fret < 0 || fret > LAST_FRET || used.has(s)) continue;
            isPlaced = true;
            used.add(s);
            positions.push({ string: s + 1, fret });
            place(i + 1);
            positions.pop();
            used.delete(s);
        }
        if (isPlaced) return;
        positions.push(null);
        place(i + 1);
        positions.pop();
    };
    place(0);
    return found.sort((a, b) => a.cost - b.cost).slice(0, MOST_CHOICES);
}

/**
 * Takes the notes that begin together, one group after the other, as MIDI
 * numbers. "tuning" has the open strings, starting with string 1. Looks for the
 * way through the whole piece with the easiest positions and the fewest moves.
 */
export function findPositions(groups: number[][], tuning: number[]): (Position | null)[][] {
    interface Step extends Choice {
        total: number;
        /** Where the hand is, also while only open strings are played. */
        at: number;
        before: Step | null;
    }
    // Many groups are the same, such as repeated chords.
    const known = new Map<string, Choice[]>();
    let steps: Step[] = [];
    for (const group of groups) {
        const key = group.join();
        const choices = known.get(key) ?? choicesFor(group, tuning);
        known.set(key, choices);
        steps = choices.map(choice => {
            let best: Step = { ...choice, total: choice.cost, at: choice.hand ?? 1, before: null };
            for (const [i, before] of steps.entries()) {
                const at = choice.hand ?? before.at;
                // Within reach the hand stays where it is.
                const highest = Math.max(0, ...choice.positions.map(p => p?.fret ?? 0));
                const stays = choice.hand === null || (choice.hand >= before.at && highest <= before.at + REACH);
                const total = before.total + choice.cost + (stays ? 0 : 1 + Math.abs(at - before.at));
                if (i === 0 || total < best.total) best = { ...choice, total, at: stays ? before.at : at, before };
            }
            return best;
        });
    }
    const result: (Position | null)[][] = [];
    let step: Step | null = steps.length ? steps.reduce((a, b) => (b.total < a.total ? b : a)) : null;
    for (; step; step = step.before) result.unshift(step.positions);
    return result;
}
