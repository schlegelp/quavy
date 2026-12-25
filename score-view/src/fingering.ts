/** Works out on which string and fret to play each note of a guitar or ukulele piece. */

export interface Position {
    /** Counted from 1, which is the string on the top line of the tablature. */
    string: number;
    fret: number;
}

/** When the notes of a group begin and end, in any unit. */
export interface Times {
    start: number;
    ends: number[];
}

/** The fingers reach this many frets without moving the hand. */
const REACH = 3;
export const LAST_FRET = 19;
/** Ending a long note too early is as bad as moving the hand by this many frets. In tests, more made hardly any difference. */
const CUT = 5;
/** Enough to find a good way through. More only costs time. */
const MOST_CHOICES = 24;

interface Choice {
    /** One per note, or null for a note that cannot be played together with the others. */
    positions: (Position | null)[];
    /** The lowest fret that is pressed, or null with only open strings. */
    hand: number | null;
    /** The highest fret that is pressed, or 0. */
    highest: number;
    cost: number;
}

/** All ways to play these notes at once, the easiest first. */
function choicesFor(notes: number[], tuning: number[], fixed: (Position | undefined)[] = []): Choice[] {
    const found: Choice[] = [];
    const positions: (Position | null)[] = [];
    const used = new Set(fixed.flatMap(p => (p ? [p.string - 1] : [])));
    const add = () => {
        const pressed = positions.flatMap(p => (p?.fret ? [p.fret] : []));
        const hand = pressed.length ? Math.min(...pressed) : null;
        const highest = Math.max(0, ...pressed);
        const stretch = highest - (hand ?? 0);
        const missing = positions.filter(p => !p).length;
        // Low positions are easier to read and play. Beyond the reach of the hand it soon gets impossible.
        const cost = missing * 1000 + (hand ?? 0) * 0.6 + pressed.length * 0.3 + stretch * 0.5 + Math.max(0, stretch - REACH) * 20;
        found.push({ positions: [...positions], hand, highest, cost });
    };
    const place = (i: number) => {
        if (i === notes.length) return add();
        if (fixed[i]) {
            positions.push(fixed[i]!);
            place(i + 1);
            positions.pop();
            return;
        }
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

/** How many fingers this takes. The first one can lie across several strings, unless an open string between them has to sound. */
function fingersFor(positions: Position[], hand: number): number {
    const pressed = positions.filter(p => p.fret);
    const flat = pressed.filter(p => p.fret === hand).map(p => p.string);
    const isBlocked = positions.some(p => !p.fret && p.string > Math.min(...flat) && p.string < Math.max(...flat));
    return isBlocked ? pressed.length : pressed.length - flat.length + Math.min(1, flat.length);
}

/** The lowest place on the neck where one hand can hold all these notes at once, or null if there is none. */
export function handFor(notes: number[], tuning: number[]): number | null {
    const positions: Position[] = [];
    let best: number | null = null;
    const place = (lowest: number, highest: number) => {
        // More notes would only stretch the hand further.
        if (highest - lowest > REACH) return;
        const i = positions.length;
        if (i === notes.length) {
            const hand = highest ? lowest : 0;
            if ((best === null || hand < best) && fingersFor(positions, hand) <= 4) best = hand;
            return;
        }
        for (const [s, open] of tuning.entries()) {
            const fret = notes[i] - open;
            if (fret < 0 || fret > LAST_FRET || positions.some(p => p.string === s + 1)) continue;
            positions.push({ string: s + 1, fret });
            if (fret) place(Math.min(lowest, fret), Math.max(highest, fret));
            else place(lowest, highest);
            positions.pop();
        }
    };
    place(Infinity, 0);
    return best;
}

/**
 * Takes the notes that begin together, one group after the other, as MIDI
 * numbers. "tuning" has the open strings, starting with string 1. Looks for the
 * way through the whole piece with the easiest positions and the fewest moves.
 * Notes with a position in "fixed" keep it. With "times", long notes are left to
 * sound where possible, while others are played.
 */
export function findPositions(groups: number[][], tuning: number[], fixed: (Position | undefined)[][] = [], times?: Times[]): (Position | null)[][] {
    interface Step extends Choice {
        total: number;
        /** Where the hand is, also while only open strings are played. */
        at: number;
        before: Step | null;
        /** What is still sounding from here on. */
        ringing: (Position & { end: number })[];
    }
    /** Of the long notes, those that can go on while others are played. */
    const stillRinging = <T extends Position>(choice: Choice, ringing: T[]): T[] =>
        ringing.filter(({ string, fret }) => {
            const again = choice.positions.find(p => p?.string === string);
            if (again) return again.fret === fret;
            return !fret || choice.hand === null || Math.max(fret, choice.highest) - Math.min(fret, choice.hand) <= REACH;
        });
    // Many groups are the same, such as repeated chords.
    const known = new Map<string, Choice[]>();
    let steps: Step[] = [];
    for (const [g, group] of groups.entries()) {
        const key = JSON.stringify([group, fixed[g]]);
        const choices = known.get(key) ?? choicesFor(group, tuning, fixed[g]);
        known.set(key, choices);
        const time = times?.[g];
        if (time) for (const step of steps) step.ringing = step.ringing.filter(r => r.end > time.start);
        steps = choices.map(choice => {
            let best: Step = { ...choice, total: choice.cost, at: choice.hand ?? 1, before: null, ringing: [] };
            for (const [i, before] of steps.entries()) {
                const stays = choice.hand === null || (choice.hand >= before.at && choice.highest <= before.at + REACH);
                const at = stays ? before.at : choice.hand!;
                const ringing = stillRinging(choice, before.ringing);
                const total = before.total + choice.cost + (stays ? 0 : 1 + Math.abs(at - before.at)) + CUT * (before.ringing.length - ringing.length);
                if (i === 0 || total < best.total) best = { ...choice, total, at, before, ringing };
            }
            if (!time) return best;
            const begin = choice.positions.flatMap((p, i) => (p ? [{ ...p, end: time.ends[i] }] : []));
            best.ringing = [...begin, ...best.ringing.filter(r => !begin.some(b => b.string === r.string))];
            return best;
        });
    }
    const result: (Position | null)[][] = [];
    let step: Step | null = steps.length ? steps.reduce((a, b) => (b.total < a.total ? b : a)) : null;
    for (; step; step = step.before) result.unshift(step.positions);
    return result;
}
