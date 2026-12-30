/** Two ways to show the place in the music besides a line: notes that light up, and a ball that bounces from note to note. */
import type * as alphaTab from '@coderline/alphatab';
import { QUARTER } from './bar';
import { temposOf } from './piece';
import { beatsOf } from './signs';
import { lastBefore, type Point, type Timeline } from './timeline';

// ------------------------------------------------------- Notes that light up

/** What sounds from one moment to the next. The names are those of the groups in alphaTab's drawing. */
interface Moment {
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

export class Lights {
    private shown = -1;
    private readonly elements = new Map<string, Element[]>();

    /** Finds all groups at once, because looking for them while the music plays would take too long. */
    constructor(surface: Element, private readonly moments: Moment[]) {
        for (const el of surface.querySelectorAll('g[class]')) for (const name of el.classList) this.elements.set(name, [...(this.elements.get(name) ?? []), el]);
    }

    show(tick: number) {
        this.change(lastBefore(this.moments, tick));
    }

    clear() {
        this.change(-1);
    }

    private change(now: number) {
        if (now === this.shown) return;
        const [before, after] = [this.shown, now].map(i => this.moments[i]?.names ?? []);
        for (const name of before) if (!after.includes(name)) this.light(name, false);
        for (const name of after) if (!before.includes(name)) this.light(name, true);
        this.shown = now;
    }

    private light(name: string, isLit: boolean) {
        for (const el of this.elements.get(name) ?? []) el.classList.toggle('lit', isLit);
    }
}

// -------------------------------------------------------- A ball that bounces

/** Such as each quarter in 4/4, and each dotted quarter in 6/8. In ticks. */
export function pulsesOf(bars: Pick<alphaTab.model.MasterBar, 'start' | 'timeSignatureNumerator' | 'timeSignatureDenominator' | 'calculateDuration'>[]): number[] {
    return bars.flatMap(bar => {
        const length = (beatsOf({ beats: bar.timeSignatureNumerator, beatType: bar.timeSignatureDenominator }).beat * 960) / QUARTER;
        return Array.from({ length: Math.ceil(bar.calculateDuration() / length) }, (_, i) => bar.start + i * length);
    });
}

/** How fast the music goes from some time on, in ticks per millisecond. */
export interface Speed {
    tick: number;
    perMs: number;
}

export const speedsOf = (score: alphaTab.model.Score, tempo: number): Speed[] => temposOf(score, tempo).map(({ from, tempo }) => ({ tick: from, perMs: (tempo * 960) / 60000 }));

const speedAt = (speeds: Speed[], tick: number) => speeds[Math.max(0, lastBefore(speeds, tick))].perMs;

/** In milliseconds. Shorter hops would only be a flicker. */
const SHORTEST_HOP = 125;

/** The ball lands on each beat, and on every note in between unless they are too fast. */
export function landingsOf(timeline: Timeline, pulses: number[], speeds: Speed[]): Point[] {
    const ticks = [...new Set([...timeline.points.map(p => p.tick), ...pulses.filter(p => p >= (timeline.points[0]?.tick ?? Infinity))])].sort((a, b) => a - b);
    const landings: Point[] = [];
    let next = 0;
    for (const tick of ticks) {
        while (next < pulses.length && pulses[next] <= tick) next++;
        const last = landings.at(-1)?.tick ?? -Infinity;
        // Triplets can be off by a tick.
        const least = SHORTEST_HOP * speedAt(speeds, tick) - 2;
        const isBeat = pulses[next - 1] === tick;
        if (!isBeat && (tick - last < least || (pulses[next] ?? Infinity) - tick < least)) continue;
        landings.push(timeline.at(tick));
    }
    return landings;
}

/** How long the ball stays on a note, in milliseconds: hardly before it sounds, and then for a moment. */
const REST = { before: 12, after: 45 };

/** Where the ball is on the way from one landing to the next. "share" is how much of the hop is over, and "time" how long it takes, in milliseconds. */
export function ballAt(landings: Point[], tick: number, timeline: Timeline, speeds: Speed[]): { x: number; y: number; line: number; share: number; time: number } | null {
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
    const toTop = isSame ? to.top : from.top;
    return { x, y: from.top + (toTop - from.top) * share, line: from.line, share, time };
}

/** How high a hop is, in pixels. As with a real ball, a short one is low. */
export const hopHeight = (milliseconds: number) => Math.max(5, Math.min(42, milliseconds * 0.075));
