/** Simple sounds of an instrument, to test listening. */
export const RATE = 24000;

export interface Played {
    midi: number;
    at: number;
    /** 1 is normal. */
    loud?: number;
    /** Released after a quarter of a second. */
    short?: boolean;
    /** The string is not stopped, and sounds for some seconds. */
    rings?: boolean;
}

/** Sound of these notes, with quiet noise. "bumps" are knocks at these moments, such as from a chair. */
export function soundOf(played: Played[], seconds: number, bumps: number[] = []): Float32Array {
    const sound = new Float32Array(Math.round(seconds * RATE));
    let seed = 1;
    for (let i = 0; i < sound.length; i++) {
        seed = (seed * 16807) % 2147483647;
        sound[i] = (seed / 2147483647 - 0.5) * 0.0005;
    }
    for (const at of bumps) {
        for (let i = 0; i < RATE / 4; i++) {
            seed = (seed * 16807) % 2147483647;
            sound[Math.round(at * RATE) + i] += 0.05 * (seed / 2147483647 - 0.5) * Math.exp((-20 * i) / RATE);
        }
    }
    for (const { midi, at, loud = 1, short, rings } of played) {
        const first = Math.round(at * RATE);
        for (let i = 0; i < (rings ? 4 : 1) * RATE && first + i < sound.length; i++) {
            const t = i / RATE;
            let wave = 0;
            for (let h = 1; h <= 6; h++) wave += Math.sin(2 * Math.PI * 440 * 2 ** ((midi - 69) / 12) * h * t) / h;
            sound[first + i] += 0.05 * loud * wave * Math.exp((rings ? -0.8 : -3) * t - (short ? Math.max(0, t - 0.25) * 40 : 0)) * Math.min(1, t * 200);
        }
    }
    return sound;
}
