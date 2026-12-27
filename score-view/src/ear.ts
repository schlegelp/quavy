/** Turns sound into how strongly each semitone is heard, for the followers and the one that waits. */

export const hearing = {
    /** Sound must be this much louder than the room. */
    gate: 3.2,
    /** The loudest tone of a note must be this much louder than the loudest of the room. */
    room: 8,
    /** Raises quiet parts of the sound; more makes them count more. */
    contrast: 50,
    /** How fast overtones get weaker. */
    overtones: 0.94
};

const SIZE = 2048;
/** The first band, as a MIDI number, and how many there are. */
export const LOWEST = 28;
export const BANDS = 84;

/** One moment of sound. */
export interface Moment {
    /** For each band, without the sound of the room. */
    strengths: Float32Array;
    loudest: number;
    /** What is louder than this does not come from the room. */
    room: number;
}

/** What is new in a moment. */
export interface News {
    /** For each band, compared with the loudest of the last seconds. Quiet parts count more than they are. */
    now: Float32Array;
    /** How much each band has risen. */
    rise: Float32Array;
    /** 0 for no new sound, near 1 for a clear new note. */
    clarity: number;
}

export class Ear {
    /** Seconds between two moments. */
    readonly frame: number;
    /** How many moments there were. */
    frames = 0;
    private readonly shrink: number;
    private readonly filter: Float32Array;
    private tail: Float32Array;
    private readonly recent = new Float32Array(SIZE);
    private waiting = 0;
    private readonly hop: number;
    private readonly rate: number;
    private readonly window = Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / SIZE));
    /** For each band, the first frequency bin and the weight of each bin from there. */
    private readonly bands: { first: number; weights: Float32Array }[] = [];
    /** The loudest of the last seconds. */
    peak = 1e-5;
    /** The sound of the room, for each band. */
    private floor: Float32Array | null = null;
    private smooth: Float32Array | null = null;
    private history: Float32Array[] = [];

    /** How much louder the room may get at each moment, as a share. */
    private readonly adapts: number;

    /** "fine" is the number of bands per semitone. Each reaches as far as the next one, times "overlap". */
    constructor(rate: number, { fine = 1, overlap = 1, adapts = 0.003 } = {}) {
        this.adapts = adapts;
        this.shrink = Math.max(1, Math.round(rate / 12000));
        this.rate = rate / this.shrink;
        this.hop = Math.round(this.rate * 0.032);
        this.frame = this.hop / this.rate;
        this.filter = lowPass(this.shrink);
        this.tail = new Float32Array(this.filter.length - 1);
        this.makeBands(fine, overlap / fine);
    }

    /** Takes the next sound, calls "step" for each new moment and gives its last result, or null if there was none. */
    push<T>(samples: Float32Array, step: (moment: Moment) => T): T | null {
        const slow = this.slowDown(samples);
        let result: T | null = null;
        for (let at = 0; at < slow.length; ) {
            const take = Math.min(this.hop - this.waiting, slow.length - at);
            this.recent.copyWithin(0, take);
            this.recent.set(slow.subarray(at, at + take), SIZE - take);
            at += take;
            this.waiting += take;
            if (this.waiting < this.hop) continue;
            this.waiting = 0;
            const moment = this.listen();
            result = moment && step(moment);
        }
        return result;
    }

    /** Null as long as it does not know how loud the room is. */
    private listen(): Moment | null {
        // The first sound only fills the window; then come a few frames for the room.
        const full = Math.ceil(SIZE / this.hop);
        if (++this.frames <= full) return null;
        const strengths = this.spectrum();
        const smooth = (this.smooth ??= strengths.slice());
        const floor = (this.floor ??= strengths.slice());
        for (let b = 0; b < strengths.length; b++) {
            smooth[b] += (strengths[b] - smooth[b]) * 0.12;
            floor[b] = Math.min(smooth[b], floor[b] * (1 + this.adapts) + 1e-7);
            strengths[b] = Math.sqrt(Math.max(0, strengths[b] ** 2 - (hearing.gate * floor[b]) ** 2));
        }
        if (this.frames <= full + 10) return null;
        return { strengths, loudest: Math.max(...strengths), room: hearing.room * Math.max(...floor) };
    }

    /** Compares a moment with those just before it. */
    compare({ strengths, loudest, room }: Moment): News {
        // Follow the loudness of the instrument and the distance of the phone.
        this.peak = Math.max(loudest, this.peak * 0.9965, room, 1e-5);
        const now = compress(strengths, this.peak);
        const before = this.history[0] ?? now;
        this.history.push(now);
        if (this.history.length > 3) this.history.shift();
        const rise = now.map((v, b) => Math.max(0, v - before[b]));
        return { now, rise, clarity: Math.min(1, Math.sqrt(dot(rise, rise)) / (0.35 * Math.sqrt(now.length) * 0.6)) };
    }

    /** Keeps only every few samples, after removing the high tones that would disturb the result. */
    private slowDown(samples: Float32Array): Float32Array {
        const { filter, shrink } = this;
        const all = new Float32Array(this.tail.length + samples.length);
        all.set(this.tail);
        all.set(samples, this.tail.length);
        const count = Math.max(0, Math.floor((all.length - filter.length) / shrink) + 1);
        const result = new Float32Array(count);
        for (let i = 0; i < count; i++) {
            let sum = 0;
            for (let j = 0; j < filter.length; j++) sum += filter[j] * all[i * shrink + j];
            result[i] = sum;
        }
        this.tail = all.slice(count * shrink);
        return result;
    }

    /** Each band is wide enough for the resolution of the spectrum. */
    private makeBands(fine: number, semitones: number) {
        const width = this.rate / SIZE;
        for (let b = 0; b < BANDS * fine; b++) {
            const centre = frequency(LOWEST + b / fine);
            const reach = Math.max(centre * 0.0595 * semitones, 1.5 * width);
            const first = Math.max(1, Math.ceil((centre - reach) / width));
            const last = Math.min(SIZE / 2 - 1, Math.floor((centre + reach) / width));
            this.bands.push({ first, weights: Float32Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => 1 - Math.abs((first + i) * width - centre) / reach) });
        }
    }

    private spectrum(): Float32Array {
        const power = powerSpectrum(this.recent, this.window);
        return Float32Array.from(this.bands, ({ first, weights }) => Math.sqrt(dot(weights, power.subarray(first))));
    }

    /** The strength of each band for one piano note, with its overtones. Those get weaker faster if "fading" is larger. */
    tone(midi: number, fading = hearing.overtones): Float32Array {
        const power = new Float32Array(SIZE / 2);
        const base = frequency(midi);
        for (let h = 1; h <= 10; h++) {
            // The strings are a little stiff, which makes the overtones slightly too high.
            const place = (base * h * Math.sqrt(1 + 0.0004 * h * h) * SIZE) / this.rate;
            // Phones hardly pick up the lowest tones.
            const strength = (h ** -fading) ** 2 / (1 + (90 / (base * h)) ** 4);
            for (let bin = Math.max(1, Math.floor(place) - 2); bin <= Math.min(SIZE / 2 - 1, place + 3); bin++) {
                power[bin] += strength * Math.max(0, Math.cos(((bin - place) / 4) * Math.PI)) ** 4;
            }
        }
        return Float32Array.from(this.bands, ({ first, weights }) => dot(weights, power.subarray(first)));
    }
}

const frequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Makes quiet parts count too, as the ear does. 1 is as loud as the peak. */
export const compress = (strengths: Float32Array, peak: number) => strengths.map(v => Math.log1p((v / (peak || 1)) * hearing.contrast) / Math.log1p(hearing.contrast));

export type Numbers = Float32Array | Float64Array;

export function addTo(sum: Numbers, values: Numbers, factor: number) {
    for (let i = 0; i < sum.length; i++) sum[i] += values[i] * factor;
}

export function dot(a: Float32Array, b: Float32Array): number {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum;
}

/** The same shape, with length 1. */
export function unit(values: Float32Array): Float32Array {
    const size = Math.sqrt(dot(values, values));
    return size > 1e-9 ? values.map(v => v / size) : values;
}

/**
 * The shape of a new sound. A note has narrow peaks, but a knock has a bit of
 * every pitch. The less a sound stands out from the pitches next to it, the
 * less is left of it.
 */
export function shapeOfNote(rise: Float32Array): Float32Array {
    const reach = 3;
    const peaks = rise.map((v, b) => {
        const around = rise.subarray(Math.max(0, b - reach), b + reach + 1);
        return v - around.reduce((sum, n) => sum + n, 0) / around.length;
    });
    const share = Math.sqrt(dot(peaks, peaks) / (dot(rise, rise) || 1));
    const like = Math.min(1, share / 0.5) ** 3;
    return centred(rise).map(v => v * like);
}

export function centred(values: Float32Array): Float32Array {
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    return unit(values.map(v => v - mean));
}

function lowPass(shrink: number): Float32Array {
    if (shrink === 1) return Float32Array.of(1);
    const reach = 6 * shrink;
    const taps = Float32Array.from({ length: 2 * reach + 1 }, (_, i) => {
        const x = ((i - reach) / shrink) * 0.9;
        const wave = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
        return wave * (0.5 + 0.5 * Math.cos((Math.PI * (i - reach)) / (reach + 1)));
    });
    const sum = taps.reduce((a, b) => a + b, 0);
    return taps.map(v => v / sum);
}

/** Fast Fourier transform. The number of samples must be a power of two. */
function powerSpectrum(samples: Float32Array, window: Float32Array): Float32Array {
    const n = samples.length;
    const re = new Float32Array(n);
    const im = new Float32Array(n);
    for (let i = 0, j = 0; i < n; i++) {
        re[j] = samples[i] * window[i];
        let bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
    }
    for (let size = 2; size <= n; size *= 2) {
        const half = size / 2;
        for (let k = 0; k < half; k++) {
            const c = COS[k * (n / size)];
            const s = SIN[k * (n / size)];
            for (let i = k; i < n; i += size) {
                const j = i + half;
                const x = re[j] * c - im[j] * s;
                const y = re[j] * s + im[j] * c;
                re[j] = re[i] - x;
                im[j] = im[i] - y;
                re[i] += x;
                im[i] += y;
            }
        }
    }
    const power = new Float32Array(n / 2);
    for (let i = 0; i < n / 2; i++) power[i] = (re[i] * re[i] + im[i] * im[i]) / (n * n);
    return power;
}

/** For the Fourier transform: the first half turn of the circle, in steps of one sample. */
const turns = Float64Array.from({ length: SIZE / 2 }, (_, k) => (-2 * Math.PI * k) / SIZE);
const COS = turns.map(Math.cos);
const SIN = turns.map(Math.sin);
