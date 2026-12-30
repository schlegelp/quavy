/** Two ways to show the place in the music besides a line: notes that light up, and a ball that bounces from note to note. */
import type * as alphaTab from '@coderline/alphatab';
import type { Timeline } from './timeline';

// ------------------------------------------------------- Notes that light up

/** What sounds from one moment to the next. The names are those of the groups in alphaTab's drawing. */
export interface Moment {
    tick: number;
    names: string[];
}

/** Every time at which a note or rest begins or ends. */
export function momentsOf(score: alphaTab.model.Score): Moment[] {
    const changes = new Map<number, { on: string[]; off: string[] }>();
    const at = (tick: number) => changes.get(tick) ?? changes.set(tick, { on: [], off: [] }).get(tick)!;
    for (const track of score.tracks) {
        for (const beat of track.staves.flatMap(s => s.bars).flatMap(b => b.voices).flatMap(v => v.beats)) {
            if (beat.graceType !== 0 || beat.isEmpty) continue;
            const start = beat.absolutePlaybackStart;
            at(start).on.push(`b${beat.id}`);
            at(start + beat.playbackDuration).off.push(`b${beat.id}`);
        }
    }
    const sounding = new Set<string>();
    return [...changes]
        .sort(([a], [b]) => a - b)
        .map(([tick, { on, off }]) => {
            for (const name of off) sounding.delete(name);
            for (const name of on) sounding.add(name);
            return { tick, names: [...sounding] };
        });
}

/** The last one that is not after this time, or -1. */
export function lastBefore(all: { tick: number }[], tick: number): number {
    let [low, high] = [-1, all.length - 1];
    while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (all[middle].tick <= tick) low = middle;
        else high = middle - 1;
    }
    return low;
}

export class Lights {
    private shown = -1;
    private lit: Element[] = [];

    constructor(private readonly surface: Element, private readonly moments: Moment[]) {}

    show(tick: number) {
        const now = lastBefore(this.moments, tick);
        if (now === this.shown) return;
        this.clear();
        this.shown = now;
        this.lit = (this.moments[now]?.names ?? []).flatMap(name => [...this.surface.getElementsByClassName(name)]);
        for (const el of this.lit) el.classList.add('lit');
    }

    clear() {
        for (const el of this.lit) el.classList.remove('lit');
        this.lit = [];
        this.shown = -1;
    }
}

// -------------------------------------------------------- A ball that bounces

/** Where the ball touches down. */
export interface Landing {
    tick: number;
    x: number;
    /** The top of the note there. */
    y: number;
    line: number;
}

/** Such as each quarter in 4/4, and each dotted quarter in 6/8. In ticks. */
export function pulsesOf(bars: Pick<alphaTab.model.MasterBar, 'start' | 'timeSignatureNumerator' | 'timeSignatureDenominator' | 'calculateDuration'>[]): number[] {
    return bars.flatMap(bar => {
        const { timeSignatureNumerator: beats, timeSignatureDenominator: type } = bar;
        const length = (3840 / type) * (type >= 8 && beats % 3 === 0 ? 3 : 1);
        return Array.from({ length: Math.ceil(bar.calculateDuration() / length) }, (_, i) => bar.start + i * length);
    });
}

/** How fast the music goes from some time on, in ticks per millisecond. */
export interface Speed {
    tick: number;
    perMs: number;
}

/** "factor" is how much faster the user plays it than written. */
export function speedsOf(score: alphaTab.model.Score, factor: number): Speed[] {
    const perMs = (tempo: number) => (tempo * factor * 960) / 60000;
    const changes = score.masterBars.flatMap(bar => bar.tempoAutomations.map(a => ({ tick: bar.start + a.ratioPosition * bar.calculateDuration(), perMs: perMs(a.value) })));
    return [{ tick: 0, perMs: perMs(score.tempo) }, ...changes];
}

export const speedAt = (speeds: Speed[], tick: number) => speeds[Math.max(0, lastBefore(speeds, tick))].perMs;

/** In milliseconds. Shorter hops would only be a flicker. */
const SHORTEST_HOP = 125;

/** The ball lands on each beat, and on every note in between unless they are too fast. */
export function landingsOf(timeline: Timeline, pulses: number[], speeds: Speed[]): Landing[] {
    const beats = new Set(pulses);
    const ticks = [...new Set([...timeline.points.map(p => p.tick), ...pulses.filter(p => p >= (timeline.points[0]?.tick ?? Infinity))])].sort((a, b) => a - b);
    const landings: Landing[] = [];
    let next = 0;
    for (const tick of ticks) {
        while (next < pulses.length && pulses[next] <= tick) next++;
        const last = landings.at(-1)?.tick ?? -Infinity;
        // Triplets can be off by a tick.
        const least = SHORTEST_HOP * speedAt(speeds, tick) - 2;
        if (!beats.has(tick) && (tick - last < least || (pulses[next] ?? Infinity) - tick < least)) continue;
        const { x, line, top } = timeline.at(tick);
        landings.push({ tick, x, y: top, line });
    }
    return landings;
}

/** How long the ball stays on a note, in milliseconds: hardly before it sounds, and then for a moment. */
const REST = { before: 12, after: 45 };

/** Where the ball is on the way from one landing to the next. "share" is how much of the hop is over, and "time" how long it takes, in milliseconds. */
export function ballAt(landings: Landing[], tick: number, timeline: Timeline, speeds: Speed[]): { x: number; y: number; line: number; share: number; time: number } | null {
    const i = Math.max(0, lastBefore(landings, tick));
    const from = landings[i];
    if (!from) return null;
    const to = landings[i + 1];
    const perMs = speedAt(speeds, from.tick);
    const whole = ((to?.tick ?? timeline.endTick) - from.tick) / perMs;
    // Not too long for a short hop.
    const part = Math.min(1, (whole * 0.35) / (REST.before + REST.after));
    const time = whole - (REST.before + REST.after) * part;
    const share = time > 0 ? Math.max(0, Math.min(1, ((tick - from.tick) / perMs - REST.after * part) / time)) : 0;
    // It leaves the line at its end, and comes down on the next one.
    const isSame = !!to && to.line === from.line;
    // Notes that it leaves out are not evenly spaced on the paper, and it passes each at its time.
    const { x } = share < 1 || !to ? timeline.at(from.tick + share * whole * perMs) : { x: isSame ? to.x : timeline.lines[from.line].right };
    const toY = isSame ? to.y : from.y;
    return { x, y: from.y + (toY - from.y) * share, line: from.line, share, time };
}

/** How high a hop is, in pixels. As with a real ball, a short one is low. */
export const hopHeight = (milliseconds: number) => Math.max(5, Math.min(42, milliseconds * 0.075));
