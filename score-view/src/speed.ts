/**
 * How fast to play a piece whose file does not say. Goes by the speed mark
 * printed on the page, such as "Andante" or "♩ = 80", or else by the notes.
 *
 * The app uses this too, so no browser-only features here.
 */

export interface Meter {
    beats: number;
    beatType: number;
}

/** Beats per minute, rather a little calmer than in concert. */
const speeds: [number, string][] = [
    [46, 'grave|larghissimo|breit'],
    [52, 'largo|largamente'],
    [60, 'lento|lent|lentement|slow|slowly|langsam|adagio|adagietto|ruhig|getragen|calmo?|tranquillo'],
    [64, 'larghetto|sostenuto'],
    [72, 'ballad|ballade|cantabile'],
    [76, 'andante|gehend'],
    [82, 'andantino|walking'],
    [94, 'moderato|moderately|moderate|modéré|modere|mässig|mäßig|massig|medium|tempo giusto'],
    [100, 'moto|bewegt|flowing|fließend|fliessend|maestoso|marziale|marcia|march|marsch|marche|bounce|swing|gently'],
    [108, 'allegretto|menuett|menuetto|minuetto|minuet|menuet|polka'],
    [116, 'lively|lebhaft|animato|animé|munter|waltz|valse|walzer|vals|leicht'],
    [124, 'allegro|fast|quick|quickly|schnell|rasch|vite|bright|brightly|brilliant|brillant|brillante|con brio|rapido|upbeat'],
    [140, 'vivace|vivo|vif|vivacissimo'],
    [164, 'presto'],
    [184, 'prestissimo']
];
/** The speed that "not too fast" and "not too slow" lead towards. */
const MIDDLE = 94;

/** Whole words only. \b does not work here, because it takes letters such as ü for the end of a word. */
const whole = (words: string) => `(?<!\\p{L})(?:${words})(?!\\p{L})`;
const word = new RegExp(whole(speeds.map(([, words]) => words).join('|')), 'giu');
const VERY = new RegExp(whole('very|molto|sehr|très|tres|assai|muy'), 'iu');
const NOT_TOO = new RegExp(`${whole('non|nicht|not|pas')}.*${whole('troppo|tanto|zu|too|trop')}`, 'iu');
/** Such as "= 80" or "= ca. 80". */
const NUMBER = /[=≈]\s*(?:c(?:a|irc)?a?\.?\s*)?(\d{2,3})(?!\d)/i;
/** Old prints have "M.M." and a note, which is seldom read as "=". */
const METRONOME = /M\.\s?M\.\D*(\d{2,3})(?!\d)/i;
/** Such as "Slowly, in 2". */
const COUNT = /(?<!\p{L})in\s+([1-4])(?!\s*[\d/])/iu;

const numberIn = (mark: string) => {
    const value = Number((NUMBER.exec(mark) ?? METRONOME.exec(mark))?.[1]);
    return value >= 30 && value <= 240 ? value : null;
};
/** The text model can lose a space, as in "Tempo diValse". */
const wordsIn = (mark: string) => mark.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').match(word) ?? [];

/** Whether a text above the music says something about the speed. */
export const isTempoMark = (text: string) => numberIn(text) !== null || wordsIn(text).length > 0;

/** How many quarter notes one beat lasts. */
function beatOf({ beats, beatType }: Meter): number {
    const isCompound = beats % 3 === 0 && beats > 3;
    // Nobody counts 3/8 in eighths, except in slow pieces.
    return isCompound || (beats === 3 && beatType >= 8) ? 12 / beatType : 4 / beatType;
}

/** Quarter notes per minute, or null if the text says nothing about the speed. */
export function tempoOf(mark: string, meter: Meter): number | null {
    const beat = beatOf(meter);
    const number = numberIn(mark);
    if (number !== null) {
        // The text model does not recognise the note before the "=", so the time signature has to tell.
        // Nobody counts that many half notes or dotted quarters, so it must mean the shorter note.
        if (beat > 1 && number > (beat === 2 ? 108 : 126)) return beat === 2 ? number : number / 2;
        return number * beat;
    }
    const words = wordsIn(mark);
    if (!words.length) return null;
    // "Allegro moderato" and "Moderately slow" are something in between.
    const each = words.map(w => speeds.find(([, all]) => new RegExp(`^(?:${all})$`, 'iu').test(w))![0]);
    let speed = each.reduce((a, b) => a + b) / each.length;
    if (NOT_TOO.test(mark)) speed = (speed + MIDDLE) / 2;
    else if (VERY.test(mark)) speed *= speed < MIDDLE ? 0.88 : 1.1;
    const count = Number(COUNT.exec(mark)?.[1]);
    const length = (4 * meter.beats) / meter.beatType;
    // Words mean something between one and three beats for a bar of 3/8.
    return perQuarter(speed, count ? length / count : length === 1.5 ? 0.75 : beat);
}

/** Longer beats go by more slowly, but not in proportion. */
const perQuarter = (speed: number, beat: number) => speed * (beat > 1 ? beat ** 0.5 : beat);

/** Notes that begin per second, in the busier bars. More than this is hard to follow, whatever the words say. */
const MOST = 8;
/** The same for pieces without any mark. */
const COMFORTABLE = 5.5;
const USUAL = 84;

/** Quarter notes per minute. "busy" is how many notes begin during a quarter note in the busier bars. */
export function startTempo(mark: string, meter: Meter, busy: number): number {
    const within = (tempo: number, perSecond: number) => Math.min(tempo, (60 * perSecond) / Math.max(busy, 0.1));
    const marked = tempoOf(mark, meter);
    // Without a mark, long beats say little about the speed.
    if (marked === null) return tidy(within(USUAL * Math.max(1, beatOf(meter)) ** 0.3, COMFORTABLE));
    return tidy(numberIn(mark) === null ? within(Math.min(200, marked), MOST) : marked);
}

const tidy = (tempo: number) => Math.round(Math.max(30, Math.min(240, tempo)));
