/**
 * Follows someone who plays a known piece, from the sound alone.
 *
 * For every place in the piece and every likely tempo it keeps a probability
 * (a hidden Markov model). Each new bit of sound makes the places that would
 * sound like it more likely. So a wrong note does little harm, the player can
 * wait anywhere, and after a jump the right place wins within a few notes.
 */

/** All times are in ticks, 960 per quarter note. */
export interface Piece {
    /** The lowest staff is hand 1, all others are hand 0. */
    notes: { midi: number; start: number; end: number; hand: 0 | 1 }[];
    /** Where each bar starts. After a jump, playing goes on from one of these. */
    bars: number[];
    /** Places where the player may leave out a repeat. */
    skips: { from: number; to: number }[];
    end: number;
    /** Expected quarter notes per minute, from each of these places on. The real tempo may be from a third to about twice this. */
    tempos: { from: number; tempo: number }[];
}

export interface Heard {
    tick: number;
    ticksPerSecond: number;
    /** How sure this place is, from 0 to 1. */
    certainty: number;
}

/** Tuned on recordings; see the "Following" part of the plan. */
export const tuning = {
    /** How much the sound of the held notes counts, and how much the start of new ones. */
    sound: 2.7,
    start: 4.4,
    /** The cost of hearing a new note where the piece has none. */
    surprise: 4,
    /** A new note is expected to stand out this much. */
    expected: 0.125,
    /** A note counts as new for this many seconds. */
    fresh: 0.15,
    tempoChange: 0.035,
    pause: 0.0012,
    /** Share that waits for a note instead of playing on without hearing it. */
    wait: 0.34,
    resume: 0.16,
    /** Chance of a jump at each clear new note, to a bar nearby or anywhere. */
    near: 4e-5,
    far: 1e-7,
    handChange: 0.0005,
    handClarity: 0.3,
    oneHand: 0.05,
    /** How much the sound counts long after a new note, compared with just after it. */
    later: 0.375,
    skip: 0.013,
    /** Sound must be this much louder than the room. */
    gate: 3.2,
    /** The loudest tone of a note must be this much louder than the loudest of the room. */
    room: 8,
    /** Raises quiet parts of the sound; more makes them count more. */
    contrast: 50,
    /** Loudness of a note after its end, because of the pedal. */
    ring: 0.38,
    /** How fast held notes fade, and how fast overtones get weaker. */
    decay: 2.3,
    overtones: 0.94,
    /** A sound this clear is taken for a new note. */
    heard: 0.2,
    /** Another place must be this many times as likely, for this many seconds. */
    convince: 10,
    patience: 0.5
};

const CELL = 80;
/** Less likely places are left out, to save time. */
const SMALL = 1e-15;
const TEMPOS = Array.from({ length: 13 }, (_, i) => 0.36 * 1.16 ** i);
const SIZE = 2048;
const LOWEST = 28;
const BANDS = 84;

interface Expected {
    /** For each event, the sound of all notes held from then on. */
    held: Float32Array[];
    /** The sound of the new notes alone, or null if this hand has none here. */
    struck: (Float32Array | null)[];
}

export class Follower {
    /** Seconds between two results. */
    private readonly frame: number;
    private readonly shrink: number;
    private readonly filter: Float32Array;
    private tail: Float32Array;
    private readonly recent = new Float32Array(SIZE);
    private waiting = 0;
    private readonly hop: number;
    private readonly window = Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / SIZE));
    /** For each band, the first frequency bin and the weight of each bin from there. */
    private readonly bands: { first: number; weights: Float32Array }[] = [];
    private peak = 1e-5;
    /** The sound of the room, for each band. */
    private floor: Float32Array | null = null;
    private smooth: Float32Array | null = null;
    private novelty = 0;
    private frames = 0;
    /** The frame in which something was first heard, or 0. */
    private begun = 0;
    /** The last frame that was louder than the room, and the last with a clear new note. */
    private lastSound = 0;
    private lastNote = 0;
    /** The certainty over the last seconds since then. */
    private trust = 0;
    /** The cell where the player was expected to start. */
    private start = 0;
    /** The most likely place, in cells. It may lie between two of them. */
    private place = 0;
    /** The marker may not pass this tick yet. */
    private limit = Infinity;
    /** For how many results another place has been better. */
    private doubt = 0;
    private history: Float32Array[] = [];

    /** Moments at which notes start, as cells, and what they should sound like. */
    private readonly events: number[];
    private readonly expected: Expected[];
    /** How likely each of these is: both hands, or only one of them, as in practice. */
    private readonly chances: Float64Array;
    private readonly usual: Float64Array;
    /** For each cell, the last event (or the number of events before the first one) and the cells since then, at the pace of the start. */
    private readonly eventAt: Int32Array;
    private readonly since: Float64Array;
    /** The cell of the event after each cell. */
    private readonly nextEvent: Int32Array;
    private readonly cells: number;
    private readonly barCells: number[];
    /**
     * For each bar, the bars that a jump to anywhere may lead to. Music repeats
     * itself, and a bar that begins like one of the next few would only cause
     * confusion. Jumps to a bar nearby do not use this list.
     */
    private readonly targets: number[][];
    private readonly skipCells: { from: number; to: number }[];
    /** Cells per frame for each tempo, at the start of the piece. The first row is standing still. */
    private readonly speeds: number[];
    /** For each cell, how much faster than at the start of the piece the music is expected to go. */
    private readonly pace: Float64Array;
    private rows: Float64Array[];
    private spare: Float64Array[];
    /** The cells that are possible at any tempo, in order. All others can be passed over. */
    private live: number[] = [];

    constructor(piece: Piece, rate: number) {
        this.shrink = Math.max(1, Math.round(rate / 12000));
        const slowRate = rate / this.shrink;
        this.hop = Math.round(slowRate * 0.032);
        this.frame = this.hop / slowRate;
        this.filter = lowPass(this.shrink);
        this.tail = new Float32Array(this.filter.length - 1);
        this.makeBands(slowRate);

        this.cells = Math.ceil(piece.end / CELL) + 1;
        const cellOf = (tick: number) => this.cellOf(tick);
        this.barCells = [...new Set(piece.bars.map(cellOf))];
        this.skipCells = piece.skips.map(s => ({ from: cellOf(s.from), to: cellOf(s.to) }));
        const { tempos } = piece;
        const ticksPerSecond = (tempos[0].tempo / 60) * 960;
        this.pace = Float64Array.from({ length: this.cells }, (_, cell) => (tempos.findLast(t => cellOf(t.from) <= cell) ?? tempos[0]).tempo / tempos[0].tempo);
        this.speeds = [0, ...TEMPOS.map(t => t * (ticksPerSecond / CELL) * this.frame)];

        const { notes } = piece;
        const starting = new Map<number, number[]>();
        for (const { start, midi } of notes) {
            const cell = cellOf(start);
            const others = starting.get(cell);
            if (others) others.push(midi);
            else starting.set(cell, [midi]);
        }
        this.events = [...starting.keys()].sort((a, b) => a - b);
        this.eventAt = new Int32Array(this.cells);
        this.since = new Float64Array(this.cells);
        this.nextEvent = new Int32Array(this.cells);
        for (let cell = 0, e = -1; cell < this.cells; cell++) {
            if (this.events[e + 1] === cell) e++;
            this.eventAt[cell] = e < 0 ? this.events.length : e;
            this.since[cell] = e < 0 ? 1e6 : (cell - this.events[e]) / this.pace[cell];
            this.nextEvent[cell] = this.events[e + 1] ?? 1e9;
        }
        // The first few notes of each bar, to recognise bars that begin alike.
        const names = this.events.map(cell => starting.get(cell)!.sort().join());
        const openings = this.barCells.map(bar => {
            const first = this.events.findIndex(e => e >= bar);
            return first < 0 ? '' : names.slice(first, first + 3).join(' ');
        });
        this.targets = this.barCells.map((_, here) => {
            const alike = new Set(openings.slice(here, here + 4));
            return this.barCells.filter((_, i) => !alike.has(openings[i]));
        });
        const hands = [0, 1].map(hand => notes.filter(n => n.hand === hand)).filter(some => some.length && some.length < notes.length);
        const tones = new Map([...new Set(notes.map(n => n.midi))].map(midi => [midi, this.tone(midi, slowRate)]));
        this.expected = [notes, ...hands].map(some => this.expect(some, tones, ticksPerSecond));
        this.chances = Float64Array.from(this.expected, (_, i) => (i ? tuning.oneHand : 1 - tuning.oneHand * hands.length));
        this.usual = this.chances.slice();

        const empty = () => this.speeds.map(() => new Float64Array(this.cells));
        this.rows = empty();
        this.spare = empty();
        this.goTo(0);
    }

    /** Expect the player at this place, for example after a tap on the screen. */
    goTo(tick: number) {
        this.start = this.place = this.cellOf(tick);
        for (const row of this.rows) row.fill(0);
        // Just before the note, so that it still has to be heard.
        const waiting = Math.max(0, this.start - 1);
        this.rows[0][waiting] = 1;
        this.live = [waiting];
        this.limit = (this.events.find(cell => cell >= this.start) ?? Infinity) * CELL;
    }

    private cellOf(tick: number): number {
        return Math.max(0, Math.min(this.cells - 1, Math.round(tick / CELL)));
    }

    /** Takes the next sound and gives the newest place, or null if there was too little sound for a new one. */
    push(samples: Float32Array): Heard | null {
        const slow = this.slowDown(samples);
        let heard: Heard | null = null;
        for (let at = 0; at < slow.length; ) {
            const take = Math.min(this.hop - this.waiting, slow.length - at);
            this.recent.copyWithin(0, take);
            this.recent.set(slow.subarray(at, at + take), SIZE - take);
            at += take;
            this.waiting += take;
            if (this.waiting === this.hop) {
                this.waiting = 0;
                heard = this.step();
            }
        }
        return heard;
    }

    // ------------------------------------------------------------ Sound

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

    /** One band per semitone, wide enough for the resolution of the spectrum. */
    private makeBands(rate: number) {
        const width = rate / SIZE;
        for (let b = 0; b < BANDS; b++) {
            const centre = frequency(LOWEST + b);
            const reach = Math.max(centre * 0.0595, 1.5 * width);
            const first = Math.max(1, Math.ceil((centre - reach) / width));
            const last = Math.min(SIZE / 2 - 1, Math.floor((centre + reach) / width));
            this.bands.push({ first, weights: Float32Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => 1 - Math.abs((first + i) * width - centre) / reach) });
        }
    }

    private spectrum(): Float32Array {
        const power = powerSpectrum(this.recent, this.window);
        return Float32Array.from(this.bands, ({ first, weights }) => Math.sqrt(dot(weights, power.subarray(first))));
    }

    // ---------------------------------------------------- What to expect

    /** What these notes should sound like at each event. */
    private expect(notes: Piece['notes'], tones: Map<number, Float32Array>, ticksPerSecond: number): Expected {
        const sorted = [...notes].sort((a, b) => a.start - b.start);
        const result: Expected = { held: [], struck: [] };
        let from = 0;
        for (const cell of this.events) {
            const now = cell * CELL;
            const perSecond = ticksPerSecond * this.pace[cell];
            const held = new Float32Array(BANDS);
            const struck = new Float32Array(BANDS);
            let isNew = false;
            while (sorted[from] && now - sorted[from].start > 8 * perSecond) from++;
            for (let i = from; i < sorted.length && this.cellOf(sorted[i].start) <= cell; i++) {
                const { midi, start, end } = sorted[i];
                const tone = tones.get(midi)!;
                if (this.cellOf(start) === cell) {
                    addTo(struck, tone, 1);
                    isNew = true;
                }
                const age = Math.max(0, now - start) / perSecond;
                // After its end a note may still sound a little, because of the pedal.
                const over = Math.max(0, now - end + 1) / perSecond;
                const loudness = Math.exp(-age * tuning.decay * 2 ** ((midi - 60) / 24)) * (over > 0 ? tuning.ring * Math.exp(-over * 2) : 1);
                if (loudness > 0.02) addTo(held, tone, loudness ** 2);
            }
            result.held.push(centred(compress(held.map(Math.sqrt), Math.sqrt(Math.max(...held)))));
            result.struck.push(isNew ? unit(compress(struck.map(Math.sqrt), Math.sqrt(Math.max(...struck)))) : null);
        }
        return result;
    }

    /** The strength of each band for one piano note, with its overtones. */
    private tone(midi: number, rate: number): Float32Array {
        const power = new Float32Array(SIZE / 2);
        const base = frequency(midi);
        for (let h = 1; h <= 10; h++) {
            // The strings are a little stiff, which makes the overtones slightly too high.
            const place = (base * h * Math.sqrt(1 + 0.0004 * h * h) * SIZE) / rate;
            // Phones hardly pick up the lowest tones.
            const strength = (h ** -tuning.overtones) ** 2 / (1 + (90 / (base * h)) ** 4);
            for (let bin = Math.max(1, Math.floor(place) - 2); bin <= Math.min(SIZE / 2 - 1, place + 3); bin++) {
                power[bin] += strength * Math.max(0, Math.cos(((bin - place) / 4) * Math.PI)) ** 4;
            }
        }
        return Float32Array.from(this.bands, ({ first, weights }) => dot(weights, power.subarray(first)));
    }

    // ------------------------------------------------------------- Place

    private step(): Heard | null {
        const { sound, start, surprise, expected, fresh, later } = tuning;
        // The first sound only fills the window; then come a few frames to learn how loud the room is.
        const full = Math.ceil(SIZE / this.hop);
        if (++this.frames <= full) return null;
        const strengths = this.spectrum();
        const smooth = (this.smooth ??= strengths.slice());
        const floor = (this.floor ??= strengths.slice());
        for (let b = 0; b < BANDS; b++) {
            smooth[b] += (strengths[b] - smooth[b]) * 0.12;
            floor[b] = Math.min(smooth[b], floor[b] * 1.003 + 1e-7);
            strengths[b] = Math.sqrt(Math.max(0, strengths[b] ** 2 - (tuning.gate * floor[b]) ** 2));
        }
        const loudest = Math.max(...strengths);
        const room = tuning.room * Math.max(...floor);
        if (this.frames <= full + 10) return null;
        if (!this.begun) {
            // Until something stands out from the room, nobody plays yet.
            if (loudest <= room) return { tick: this.place * CELL, ticksPerSecond: 0, certainty: 1 };
            this.begun = this.lastNote = this.frames;
            this.trust = 0;
        } else if ((this.lastNote - this.begun) * this.frame < 0.5 && (this.frames - this.lastSound) * this.frame > 2) {
            // One short sound and then silence: it was only a page or a chair.
            this.begun = 0;
            this.goTo(this.start * CELL);
            return { tick: this.place * CELL, ticksPerSecond: 0, certainty: 1 };
        } else if ((this.frames - this.begun) * this.frame < 10 && loudest > this.peak * 6 && this.trust < 0.8) {
            // Something far louder soon after that is the real beginning, unless the notes before it fitted well.
            this.goTo(this.start * CELL);
        }
        if (loudest > room) this.lastSound = this.frames;
        // Follow the loudness of the instrument and the distance of the phone.
        this.peak = Math.max(loudest, this.peak * 0.9965, room, 1e-5);
        const now = compress(strengths, this.peak);
        const before = this.history[0] ?? now;
        this.history.push(now);
        if (this.history.length > 3) this.history.shift();
        const rise = now.map((v, b) => Math.max(0, v - before[b]));
        const size = Math.sqrt(dot(rise, rise));
        // 0 for no new sound, near 1 for a clear new note.
        const clarity = Math.min(1, size / (0.35 * Math.sqrt(BANDS) * 0.6));
        this.novelty = Math.max(clarity, this.novelty * 0.9);
        const loudness = Math.min(1, loudest / this.peak / 0.03);
        const shape = centred(now);
        const riseShape = unit(rise);

        const { cells, eventAt, since, chances } = this;
        const count = this.events.length;
        const weight = sound * loudness * (later + (1 - later) * this.novelty);
        this.move(clarity);
        // Add up the places for each event, because all of them share the same fit.
        const freshPlaces = new Float64Array(count + 1);
        const oldPlaces = new Float64Array(count + 1);
        const reaches = this.speeds.map(speed => (speed ? Math.max(1, Math.round((fresh / this.frame) * speed)) : 0));
        const possible = new Uint8Array(cells);
        for (const [r, row] of this.rows.entries()) {
            const reach = reaches[r];
            for (let cell = 0; cell < cells; cell++) {
                const p = row[cell];
                if (p === 0) continue;
                if (p < SMALL) row[cell] = 0;
                else {
                    (since[cell] < reach ? freshPlaces : oldPlaces)[eventAt[cell]] += p;
                    possible[cell] = 1;
                }
            }
        }
        this.live = [];
        for (let cell = 0; cell < cells; cell++) if (possible[cell]) this.live.push(cell);
        const silent = Math.exp(-surprise * clarity);
        // How well each event fits, just after its notes start and later on.
        const fits = this.expected.map(({ held, struck }) => {
            const whenFresh = new Float64Array(count + 1);
            const whenOld = new Float64Array(count + 1);
            let sumFresh = 0;
            let sumOld = 0;
            for (let e = 0; e < count; e++) {
                if (!freshPlaces[e] && !oldPlaces[e]) continue;
                const fit = Math.exp(weight * dot(shape, held[e]));
                const notes = struck[e];
                whenOld[e] = fit * silent;
                whenFresh[e] = notes ? fit * Math.exp(start * (clarity * dot(riseShape, notes) - expected)) : whenOld[e];
                sumFresh += freshPlaces[e] * whenFresh[e];
                sumOld += oldPlaces[e] * whenOld[e];
            }
            // Before the first note there should be silence.
            whenFresh[count] = whenOld[count] = silent;
            const all = sumFresh + freshPlaces[count] * silent + (sumOld + oldPlaces[count] * silent);
            return { whenFresh, whenOld, all };
        });
        const all = fits.map(fit => fit.all);
        const total = all.reduce((sum, v, i) => sum + v * chances[i], 0);
        const freshFit = new Float64Array(count + 1);
        const oldFit = new Float64Array(count + 1);
        for (const [i, { whenFresh, whenOld }] of fits.entries()) {
            addTo(freshFit, whenFresh, chances[i] / total);
            addTo(oldFit, whenOld, chances[i] / total);
        }
        for (const [r, row] of this.rows.entries()) {
            const reach = reaches[r];
            for (const cell of this.live) {
                row[cell] *= (since[cell] < reach ? freshFit : oldFit)[eventAt[cell]];
            }
        }
        // The player may change between one hand and both at any time.
        // Silence says nothing about the hands, so only clear new notes count.
        if (clarity > tuning.handClarity) {
            const { handChange } = tuning;
            for (let i = 0; i < chances.length; i++) chances[i] = ((chances[i] * all[i]) / total) * (1 - handChange) + handChange * this.usual[i];
        }
        const heard = this.best();
        this.trust += (heard.certainty - this.trust) * 0.04;
        if (clarity > tuning.heard) this.lastNote = this.frames;
        // In a pause the likely places slowly run ahead. Show no more than the next note until a new one is heard.
        if (clarity > tuning.heard || this.limit === Infinity) {
            this.limit = this.nextEvent[Math.round(this.place)] * CELL;
        }
        return heard.tick < this.limit ? heard : { ...heard, tick: this.limit, ticksPerSecond: 0 };
    }

    /** Moves every possibility on by one frame. */
    private move(clarity: number) {
        const { tempoChange, pause, wait, resume, near, far, skip } = tuning;
        const { rows, spare, cells, speeds, pace, live } = this;
        for (const row of spare) row.fill(0);
        const still = spare[0];
        const playing = speeds.length - 1;
        for (let r = 1; r <= playing; r++) {
            const row = rows[r];
            const to = spare[r];
            const slower = spare[Math.max(1, r - 1)];
            const faster = spare[Math.min(playing, r + 1)];
            for (const cell of live) {
                const p = row[cell];
                if (p === 0) continue;
                const speed = speeds[r] * pace[cell];
                const whole = Math.floor(speed);
                const part = speed - whole;
                still[cell] += p * pause;
                const next = this.nextEvent[cell];
                for (let i = 0; i < 2; i++) {
                    let q = p * (1 - pause) * (i ? part : 1 - part);
                    const step = Math.min(cells - 1, cell + whole + i);
                    // A new note on the way: some wait in front of it until it is heard.
                    if (step >= next) {
                        still[next - 1] += q * wait;
                        q *= 1 - wait;
                    }
                    to[step] += q * (1 - 2 * tempoChange);
                    slower[step] += q * tempoChange;
                    faster[step] += q * tempoChange;
                }
            }
        }
        const row = rows[0];
        for (let cell = 0; cell < cells; cell++) {
            const p = row[cell];
            if (p === 0) continue;
            still[cell] += p * (1 - resume);
            // The first cell has no cell before it to wait in, so waiting there needs a note of its own.
            const next = Math.min(cells - 1, this.start === 0 && cell === 0 ? 0 : cell + 1);
            for (let r = 1; r <= playing; r++) spare[r][next] += (p * resume) / playing;
        }
        for (const { from, to } of this.skipCells) {
            for (let r = 1; r <= playing; r++) {
                for (let cell = from; cell < Math.min(cells, from + Math.ceil(speeds[r] * pace[from])); cell++) {
                    const p = spare[r][cell] * skip;
                    spare[r][cell] -= p;
                    spare[r][to] += p;
                }
            }
        }
        // Most jumps go back a few bars, to try them again.
        const here = this.barCells.findLastIndex(cell => cell <= this.place);
        const chance = Math.max(0, clarity - 0.3) / playing;
        const addJump = (cell: number, share: number) => {
            for (let r = 1; r <= playing; r++) spare[r][cell] += share;
        };
        for (const cell of this.barCells.slice(Math.max(0, here - 8), here + 3)) addJump(cell, (chance * near) / 11);
        const targets = this.targets[here];
        for (const cell of targets) addJump(cell, (chance * far) / targets.length);
        this.rows = spare;
        this.spare = rows;
    }

    /**
     * The most likely place. Music repeats itself, so for a moment another
     * place may fit just as well. The result therefore stays near the last one
     * until another place has been clearly better for a while.
     */
    private best(): Heard {
        const { cells, rows } = this;
        const sum = new Float64Array(cells + 1);
        for (const row of rows) for (const cell of this.live) sum[cell + 1] += row[cell];
        for (let cell = 0; cell < cells; cell++) sum[cell + 1] += sum[cell];
        // The stretch of one quarter note with the highest probability.
        const reach = Math.min(cells, 960 / CELL);
        const bestIn = (from: number, to: number) => {
            let at = from;
            let certainty = -1;
            for (let cell = Math.max(0, from); cell <= Math.min(cells - reach, to); cell++) {
                const p = sum[cell + reach] - sum[cell];
                if (p > certainty) [at, certainty] = [cell, p];
            }
            return { at, certainty };
        };
        let found = bestIn(0, cells - reach);
        const near = bestIn(Math.round(this.place) - 2 * reach, Math.round(this.place) + reach);
        const elsewhere = Math.abs(found.at - near.at) > reach;
        this.doubt = elsewhere && found.certainty >= tuning.convince * near.certainty ? this.doubt + 1 : 0;
        if (this.doubt * this.frame >= tuning.patience) {
            this.doubt = 0;
            // The limit was for the old place.
            this.limit = Infinity;
        } else if (elsewhere) {
            // With nothing left nearby, stand still.
            if (near.certainty < 1e-9) return { tick: this.place * CELL, ticksPerSecond: 0, certainty: 0 };
            found = near;
        }

        let place = 0;
        let speed = 0;
        for (let cell = found.at; cell < found.at + reach; cell++) {
            for (let r = 0; r < rows.length; r++) {
                place += cell * rows[r][cell];
                speed += this.speeds[r] * this.pace[cell] * rows[r][cell];
            }
        }
        const scale = found.certainty || 1;
        this.place = place / scale;
        return { tick: this.place * CELL, ticksPerSecond: ((speed / scale) * CELL) / this.frame, certainty: found.certainty };
    }
}

const frequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Makes quiet parts count too, as the ear does. 1 is as loud as the peak. */
const compress = (strengths: Float32Array, peak: number) => strengths.map(v => Math.log1p((v / (peak || 1)) * tuning.contrast) / Math.log1p(tuning.contrast));

type Numbers = Float32Array | Float64Array;

function addTo(sum: Numbers, values: Numbers, factor: number) {
    for (let i = 0; i < sum.length; i++) sum[i] += values[i] * factor;
}

function dot(a: Float32Array, b: Float32Array): number {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum;
}

function unit(values: Float32Array): Float32Array {
    const size = Math.sqrt(dot(values, values));
    return size > 1e-9 ? values.map(v => v / size) : values;
}

function centred(values: Float32Array): Float32Array {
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
