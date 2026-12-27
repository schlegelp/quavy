/**
 * Waits for someone who practises a known piece: it goes on only when the
 * right notes were struck.
 *
 * It takes what is new in the sound apart into the keys that could have made
 * it (a non-negative matrix factorisation with a fixed pattern for each key).
 * A key counts as struck if it stands out from its neighbours, which would
 * leave similar traces. A step is done when all of its keys were struck.
 */
import { dot, Ear, type Moment, unit } from './ear';
import type { Heard } from './follower';

/** Notes that start together. */
export interface Step {
    tick: number;
    midis: number[];
}

/** Steps to wait for, only with keys that are audible, and where the piece ends. */
export interface Practice {
    steps: Step[];
    end: number;
}

/** Tuned on recorded piano notes in five rooms; see the "Following" part of the plan. */
export const waitTuning = {
    /** New sound is compared with the quietest of so many moments before it. */
    back: 6,
    /** Bands per semitone, and how much they overlap, for notes that are out of tune. */
    fine: 3,
    overlap: 1.3,
    /** How fast the room can get louder. Slowly, or a note that is repeated for a while would be taken for a noise in it. */
    adapts: 0.0003,
    /** A new sound must be this loud, compared with the loudest of the last seconds. That fades by this factor at each moment. */
    loud: 0.0208,
    fading: 0.9985,
    /** The sum of its peaks must be this share of the whole. A knock has a bit of every pitch. */
    peaks: 0.62,
    /** Each key must have this share of the loudest one. */
    share: 0.12,
    /** The same for expected keys that are an overtone of another, or were just played, as factors. */
    hidden: 0.18,
    again: 0.15,
    /** The same for chords of more than three notes. */
    full: 0.3,
    /** A key must be this much stronger than its neighbours, than those it could be an overtone of, and than any other. */
    neighbours: 1.3,
    below: 0.8,
    foreign: 0.47,
    /** The cost of any key, and how much more an unexpected one costs. */
    sparse: 3 * 0.0737,
    unexpected: 3,
    rounds: 30,
    /** A key can be struck again once it has fallen to this share. */
    fallen: 0.57,
    /** After a step, its keys do not count for this many seconds, and their overtones for so many, because they may only swell. */
    swell: 0.34,
    swellOver: 0.2,
    /** A key that was struck counts for this many seconds, so chords can be broken. */
    keep: 1.5,
    /** Each further try at the same step makes it easier by this factor, up to so many times. */
    easier: 0.6,
    tries: 3,
    /** Tries are at least this many seconds apart. */
    apart: 0.5
};

/** Keys outside of this range are hard to hear for a phone. */
const LOW = 28;
const COUNT = 73;
export const isAudible = (midi: number) => midi >= LOW && midi < LOW + COUNT;
/** How far overtones are above a note, in semitones. */
const OVERTONES = [12, 19, 24, 28, 31, 36];

export class Waiter {
    private readonly ear: Ear;
    private peak = 1e-5;
    /** Two patterns for each key: a usual one, and then those with strong overtones. */
    private readonly patterns: Pattern[];
    /** The step to wait for. */
    private index = 0;
    private past: Float32Array[] = [];
    /** For each key, its loudest since it was struck, or 0 if it can be struck again. */
    private readonly loudest = new Float32Array(COUNT);
    /** For each key, the moment from which it can count again. */
    private readonly freeAt = new Float64Array(COUNT);
    /** Strokes that belong to no step yet, as keys and moments. */
    private strokes: { key: number; at: number }[] = [];
    /** Tries at this step, and the moment of the last. */
    private tries = 0;
    private lastTry = -Infinity;

    constructor(private readonly practice: Practice, rate: number) {
        this.ear = new Ear(rate, waitTuning);
        this.patterns = [undefined, 0].flatMap(fading => Array.from({ length: COUNT }, (_, key) => patternOf(unit(this.ear.tone(LOW + key, fading).map(Math.sqrt)))));
    }

    /** Waits for the first notes from this place on. */
    goTo(tick: number) {
        const next = this.practice.steps.findIndex(s => s.tick >= tick);
        this.index = next < 0 ? this.practice.steps.length : next;
        this.strokes = [];
        this.begin();
    }

    push(samples: Float32Array): Heard | null {
        return this.ear.push(samples, moment => this.step(moment));
    }

    private begin() {
        this.tries = 0;
        this.lastTry = -Infinity;
    }

    private midisAt = (index: number) => this.practice.steps[index]?.midis ?? [];
    private secondsSince = (frame: number) => (this.ear.frames - frame) * this.ear.frame;

    private step(moment: Moment): Heard {
        const { ear, past } = this;
        const { back, loud, fading, peaks, keep, apart } = waitTuning;
        const { strengths, loudest, room } = moment;
        this.peak = Math.max(loudest, this.peak * fading, room, 1e-5);
        const before = quietest(past);
        past.push(strengths);
        if (past.length > back) past.shift();
        if (before) {
            const rise = strengths.map((v, b) => Math.max(0, v - before[b]));
            const size = Math.sqrt(dot(rise, rise));
            const least = loud * this.peak;
            const isNote = size > least && loudest > room && peaksOf(rise) / size >= peaks;
            if (isNote && this.secondsSince(this.lastTry) > apart) {
                this.tries++;
                this.lastTry = ear.frames;
            }
            this.findStrokes(isNote ? this.split(rise) : new Float32Array(COUNT), least);
        }
        this.strokes = this.strokes.filter(s => this.secondsSince(s.at) < keep);
        while (this.finishStep());
        return { tick: this.practice.steps[this.index]?.tick ?? this.practice.end, ticksPerSecond: 0, certainty: 1 };
    }

    /** Which keys were struck at this moment. "power" says how strongly each is in the new sound. */
    private findStrokes(power: Float32Array, least: number) {
        const { share, hidden, again, full, neighbours, below, foreign, fallen, easier, tries } = waitTuning;
        const now = this.midisAt(this.index);
        const last = this.midisAt(this.index - 1);
        const wanted = new Set([...now, ...this.midisAt(this.index + 1)]);
        const need = Math.max(least, share * Math.max(...power));
        const related = (midi: number) => now.some(m => [1, 2, 5, 7, ...OVERTONES].includes(Math.abs(midi - m)));
        const strangest = power.reduce((most, v, key) => (v > most && !wanted.has(LOW + key) && !related(LOW + key) ? v : most), 0);
        for (const [key, v] of power.entries()) {
            const midi = LOW + key;
            if (this.ear.frames < this.freeAt[key]) {
                this.loudest[key] = 0;
                continue;
            }
            if (this.loudest[key]) {
                this.loudest[key] = Math.max(this.loudest[key], v);
                if (v < fallen * this.loudest[key]) this.loudest[key] = 0;
                continue;
            }
            let ease = 1;
            if (now.includes(midi)) {
                ease = easier ** Math.min(tries, Math.max(0, this.tries - 1));
                if (now.some(m => OVERTONES.includes(midi - m))) ease *= hidden;
                if (last.includes(midi)) ease *= again;
                if (now.length > 3) ease *= full;
            }
            // Expected keys are no rivals of each other, but the next step may be a trace of this one.
            const rivals = (...steps: number[]) => Math.max(...steps.map(d => (now.includes(midi) && wanted.has(midi + d) ? 0 : (power[key + d] ?? 0))));
            const isClear = v >= neighbours * rivals(-2, -1, 1, 2) && v >= below * rivals(-12, -19, -24) && v >= foreign * strangest;
            if (!isClear || v < need * ease) continue;
            this.loudest[key] = v;
            this.strokes.push({ key, at: this.ear.frames });
        }
    }

    /** Goes on to the next step if all keys of this one were struck. That uses up their strokes, and all before them. */
    private finishStep(): boolean {
        const { swell, swellOver } = waitTuning;
        const now = this.midisAt(this.index);
        const found = now.map(midi => this.strokes.findLast(s => s.key === midi - LOW));
        if (!now.length || !found.every(s => s !== undefined)) return false;
        const first = Math.min(...found.map(s => s.at));
        // What sounds along with these keys is not a stroke for the next step.
        const isAlong = (key: number) => found.some(s => s.key === key || OVERTONES.includes(key - s.key));
        this.strokes = this.strokes.filter(s => s.at >= first && !isAlong(s.key));
        for (let key = 0; key < COUNT; key++) {
            const time = found.some(s => s.key === key) ? swell : isAlong(key) ? swellOver : 0;
            this.freeAt[key] = Math.max(this.freeAt[key], this.ear.frames + time / this.ear.frame);
        }
        // Anything new has to be louder than from now on.
        this.past = this.past.slice(-1);
        this.index++;
        this.begin();
        return true;
    }

    /** How strongly each key is in this sound. */
    private split(sound: Float32Array): Float32Array {
        const { sparse, unexpected, rounds } = waitTuning;
        const { patterns } = this;
        // The neighbours cost no more than the expected keys, so that they are not taken for them.
        const cheap = new Set(this.midisAt(this.index).flatMap(m => [-2, -1, 0, 1, 2].map(d => m + d - LOW)));
        const costs = patterns.map(({ size }, i) => size + sparse * (cheap.has(i % COUNT) ? 1 : unexpected));
        const shares = new Float32Array(patterns.length).fill(sound.reduce((sum, v) => sum + v, 0) / patterns.length);
        const ratio = new Float32Array(sound.length);
        // This is nearly all of the work, so it has plain loops.
        for (let round = 0; round < rounds; round++) {
            ratio.fill(1e-9);
            for (const [i, { first, values }] of patterns.entries()) {
                const share = shares[i];
                if (share >= 1e-9) for (let b = 0; b < values.length; b++) ratio[first + b] += values[b] * share;
            }
            for (let b = 0; b < ratio.length; b++) ratio[b] = sound[b] / ratio[b];
            for (const [i, { first, values }] of patterns.entries()) {
                if (shares[i] < 1e-9) continue;
                let sum = 0;
                for (let b = 0; b < values.length; b++) sum += values[b] * ratio[first + b];
                shares[i] *= sum / costs[i];
            }
        }
        return shares.slice(0, COUNT).map((v, key) => v + shares[key + COUNT]);
    }
}

/** What a key sounds like, from the first band that has a part of it to the last one. */
interface Pattern {
    first: number;
    values: Float32Array;
    /** The sum of all values. */
    size: number;
}

function patternOf(tone: Float32Array): Pattern {
    const first = tone.findIndex(v => v > 0);
    return { first, values: tone.slice(first, tone.findLastIndex(v => v > 0) + 1), size: tone.reduce((sum, v) => sum + v, 0) };
}

/** For each band, the least of these moments without the last one, in which a new note may have begun already. */
function quietest(past: Float32Array[]): Float32Array | null {
    if (!past.length) return null;
    const least = past[0].slice();
    for (const strengths of past.slice(1, -1)) for (let b = 0; b < least.length; b++) least[b] = Math.min(least[b], strengths[b]);
    return least;
}

/** How much of a sound stands out from the bands around it. */
function peaksOf(rise: Float32Array): number {
    const reach = 3 * waitTuning.fine;
    let sum = 0;
    let around = 0;
    for (let b = 0; b < reach; b++) around += rise[b];
    for (let b = 0; b < rise.length; b++) {
        if (b + reach < rise.length) around += rise[b + reach];
        if (b > reach) around -= rise[b - reach - 1];
        const count = Math.min(rise.length - 1, b + reach) - Math.max(0, b - reach) + 1;
        sum += (rise[b] - around / count) ** 2;
    }
    return Math.sqrt(sum);
}
