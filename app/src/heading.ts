/** Finds the title and the composer among the lines of text above the music. */
import type { Heading, TextLine } from '../modules/clefcatch-engine';

/** Either can be empty: a gap is easier to notice than a wrong name. */
export interface Names {
    title: string;
    composer: string;
}

// ------------------------------------------------ Words that tell what a line is

const COMPOSING = 'music|musik|musique|musica|música|melody|melodie|melodia|composed|composer|compositeur|compositor|composta|komponist|komponiert|written|(?:comp|komp|mus)\\.';
/** What other people did. */
const OTHER =
    "words|lyrics?|lyricist|texte?|worte|paroles|poem|gedicht|testo|letra|arr|arr[’']d|arranged|arrangement|arranger|bearb|bearbeitet|bearbeitung|arrangiert|transcribed|transcription|trans[’']?d|" +
    'übertragen|übertragung|adapted|edited|editor|ed\\.|edition|hrsg|herausgegeben|herausgeber|revised|revidiert|translated|translation|version|copyright|published|publisher|recorded|performed|sung|' +
    'fingered|fingering|harmoni[sz]ed|simplified|engraved';
/** Common words at the edges of a page that look like a name when they have a capital letter. */
const COMMON = new Set(
    (
        'easy simple beginner beginners intermediate advanced difficult level grade medium fast slow slowly moderate moderately lively freely gently brightly swing rock ballad waltz tempo rubato ' +
        'allegro allegretto andante andantino adagio moderato presto vivace largo lento grave langsam schnell mässig lebhaft ' +
        'piano pianoforte klavier voice vocal vocals gesang guitar gitarre violin violine violino viola cello violoncello flute flöte clarinet trumpet organ orgel strings orchestra choir solo duet duett trio ' +
        'primo secondo full score part parts lead sheet from for für pour aus with mit film movie musical theme book volume vol'
    ).split(' ')
);
const PARTICLES = new Set('van von de der den del della di da das do dos du la le ten ter te af av and und et y e zu zur zum'.split(' '));

/** Whole words only. \b does not work here, because it takes letters such as ü for the end of a word. */
const whole = (words: string) => `(?<!\\p{L})(?:${words})(?!\\p{L})`;
/** Such as "Words and Music by" or "Arr.:". Short forms with a full stop need nothing after them. */
const CREDIT = new RegExp(`${whole(`${COMPOSING}|${OTHER}`)}(?:[\\s,&/+.]*(?:(?:and|und|et|y|e)\\s+)?${whole(`${COMPOSING}|${OTHER}`)})*(?:[\\s.]*${whole('by|von|par|por')}|\\s*\\.?\\s*:|(?<=\\.))\\s*`, 'giu');
/** These also stand in titles, such as "Musica de cámara", so they only count at the right edge. */
const CREDIT_WITH_DE = new RegExp(`^\\P{L}*${whole('musica|música|musique|composta')}\\s+${whole('de|di|da')}\\s+`, 'iu');
/** Something may lie on the page there, or the word was misread. */
const DAMAGED_CREDIT = /^\W*(words|lyrics)\s*(and|&).*?\bby\s+/i;
const COMPOSES = new RegExp(whole(COMPOSING), 'iu');
const OTHERS = new RegExp(whole(OTHER), 'iu');
const STARTS_WITH_OTHERS = new RegExp(`^\\P{L}*${whole(OTHER)}`, 'iu');
/** Joins two names, at the start or at the end of a line. */
const STARTS_WITH_AND = /^(&|(and|und|et|y)\s)/i;
const ENDS_WITH_AND = /(,|&|\b(and|und|et|y))$/i;
const WORK_NUMBER =
    /(?:(?<!\p{L})(?:op|opus|no|nr|bwv|hwv|kv|k|d|s|rv|woo|anh)(?!\p{L})\.?|n[°º]|№)\s*\d[\d:.,/a-z]*(\s*\(\w+\))?(\s*posth\.?)?|(?<!\p{L})(?:(?:op|opus|no|nr)\.?\s*[ivx]+(?!\p{L})|hob(?!\p{L})\.?\s*[ivx\d:.a-z]+)/giu;

// ------------------------------------------------ Finding the lines

/** Titles are at least this large, compared with the length of the staff. Tempo marks and names are smaller. */
const MIN_TITLE = 0.028;
/** Below this, text was more likely misread. */
const CERTAIN = 0.6;
/** Below this, it was probably not text at all. */
const POSSIBLE = 0.4;

const middle = (l: TextLine) => (l.left + l.right) / 2;
/** Titles in other scripts than Latin are left to the user, because these rules were never tried on them. */
const letters = (text: string) => text.match(/\p{Script=Latin}/gu)?.length ?? 0;

export function namesIn({ width, lines }: Heading): Names {
    // A shorter "staff" is a drawing or a table that was mistaken for one.
    if (width < 25) return { title: '', composer: '' };
    const rows = joinRows(lines.filter(l => l.confidence >= POSSIBLE && l.above > 0.3 && middle(l) > -0.08 * width && middle(l) < 1.08 * width)).sort((a, b) => b.above - a.above);
    const title = findTitle(rows, width);
    const rest = rows.filter(r => r.confidence >= CERTAIN && !title.includes(r));
    return {
        // Half a title would look like a whole one.
        title: title.every(r => r.confidence >= CERTAIN) ? tidyTitle(title.map(r => r.text).join(' ')) : '',
        composer: tidyName(findCredit(rest, width) || (title.length ? findName(rest, width) : ''))
    };
}

/** Puts together what was found as separate pieces of the same printed line. */
function joinRows(lines: TextLine[]): TextLine[] {
    const rows: TextLine[] = [];
    for (const line of [...lines].sort((a, b) => a.left - b.left)) {
        const row = rows.find(r => {
            const gap = line.left - r.right;
            const small = Math.min(r.height, line.height);
            // Where the row would be if it went on to this piece.
            const expected = r.above - r.slope * (middle(line) - middle(r));
            return gap > -small && gap < 1.5 * small && Math.abs(line.above - expected) < 0.5 * small && small > 0.6 * Math.max(r.height, line.height);
        });
        if (!row) {
            rows.push({ ...line });
            continue;
        }
        const share = (line.right - line.left) / (line.right - row.left);
        row.text += ` ${line.text}`;
        row.above += (line.above - row.above) * share;
        row.height = Math.max(row.height, line.height);
        row.confidence = Math.min(row.confidence, line.confidence);
        row.right = Math.max(row.right, line.right);
    }
    return rows;
}

function findTitle(rows: TextLine[], width: number): TextLine[] {
    const candidates = rows.filter(
        r =>
            letters(r.text) >= 0.5 * r.text.replace(/\s/g, '').length &&
            r.height >= MIN_TITLE * width &&
            Math.abs(middle(r) - width / 2) < 0.2 * width &&
            // A subtitle, unless the title only begins with brackets.
            !/^\s*\([^)]*\)?\P{L}*$/u.test(r.text) &&
            !creditsIn(r.text).length
    );
    // Shorter words are chord symbols, or signs such as 8va. Work numbers alone are no title either.
    const main = candidates.filter(r => /\p{Script=Latin}{3}/u.test(r.text.replace(WORK_NUMBER, '')));
    if (!main.length) return [];
    const best = main.reduce((a, b) => (b.height > a.height ? b : a));
    // Long titles go over several lines of the same size. Subtitles are smaller.
    const at = candidates.indexOf(best);
    const belongs = (a: TextLine, b: TextLine | undefined) =>
        !!b && letters(b.text) > 0 && b.height > 0.85 * best.height && Math.abs(a.above - b.above) < 1.9 * best.height;
    let first = at;
    let last = at;
    while (belongs(candidates[first], candidates[first - 1])) first--;
    while (belongs(candidates[last], candidates[last + 1])) last++;
    return candidates.slice(first, last + 1);
}

interface Credit {
    composes: boolean;
    names: string;
}

/** "Words by A, music by B" has two. Empty if the line does not start with one, as in "The Sound of Music: Act One". */
function creditsIn(text: string): Credit[] {
    const found = [...text.matchAll(CREDIT)];
    if (!found.length || /\p{L}/u.test(text.slice(0, found[0].index))) return [];
    return found.map((match, i) => ({
        composes: COMPOSES.test(match[0]),
        names: beforeOthers(text.slice(match.index + match[0].length, found[i + 1]?.index))
    }));
}

/** Leaves out what follows the names, such as "arranged for two pianos". */
function beforeOthers(text: string): string {
    const next = OTHERS.exec(text);
    return (next ? text.slice(0, next.index) : text).trim();
}

/** The names of the composers if this line has them. They can also be empty, when they follow in the next line. */
function composersIn(row: TextLine, width: number): string | null {
    const { text } = row;
    const credits = creditsIn(text);
    if (credits.length) return credits.find(c => c.composes)?.names ?? null;
    const isAtEdge = row.right > 0.85 * width;
    const start = DAMAGED_CREDIT.exec(text) ?? (isAtEdge ? CREDIT_WITH_DE.exec(text) : null);
    if (start) return beforeOthers(text.slice(start.index + start[0].length));
    // "By A. Geibel", or at the edge also "from William Tell by Rossini".
    const by = isAtEdge ? /^(.*\P{L})?by\s+/iu.exec(text) : /^\P{L}*by\s+/iu.exec(text);
    if (!by || OTHERS.test(by[0])) return null;
    const names = beforeOthers(text.slice(by[0].length));
    return isName(names) ? names : null;
}

/** Names after words such as "Music by", which can go on in the lines below. */
function findCredit(rows: TextLine[], width: number): string {
    for (const [i, row] of rows.entries()) {
        let names = composersIn(row, width);
        if (names === null) continue;
        // Something else follows on the same line, so the names are complete.
        const isComplete = names !== '' && !row.text.trim().endsWith(names);
        let previous = row;
        for (const next of isComplete ? [] : rows.slice(i + 1)) {
            const isBelow = next.left < previous.right && next.right > previous.left;
            if (!isBelow) continue;
            const goesOn = names ? ENDS_WITH_AND.test(names) || STARTS_WITH_AND.test(next.text) : isName(next.text);
            if (!goesOn || STARTS_WITH_OTHERS.test(next.text) || previous.above - next.above > 2.4 * previous.height || letters(next.text) < 4) break;
            names = `${names} ${beforeOthers(next.text)}`.trim();
            previous = next;
        }
        if (letters(names) >= 3) return names;
    }
    return '';
}

/** Without such words, the composer usually stands alone at the right edge. */
function findName(rows: TextLine[], width: number): string {
    const names = rows
        .filter(r => r.right > 0.85 * width && r.left > 0.5 * width && r.confidence >= 0.7 && !STARTS_WITH_AND.test(r.text) && !creditsIn(r.text).length)
        .map(r => r.text)
        .filter(isName);
    // A single word is more often something else.
    return names.find(n => /\p{L}[\s.]+\P{L}*\p{L}/u.test(withoutNumbers(n))) ?? names[0] ?? '';
}

function isName(text: string): boolean {
    const name = withoutNumbers(text);
    if (letters(name) < 4 || /\d/.test(name) || OTHERS.test(name)) return false;
    const words = name.split(/[\s.,&-]+/).filter(word => letters(word));
    return words.every(word => (PARTICLES.has(word) || /^\P{L}*(d[’'])?\p{Lu}/u.test(word)) && !COMMON.has(word.toLowerCase()));
}

// ------------------------------------------------ Tidying up

/** Without years, work numbers and anything in brackets. */
const withoutNumbers = (text: string) =>
    text
        .replace(/\s*\([^)]*\)?/g, '')
        .replace(/[\s,]*(\*|b\.|geb\.)?\s*\b[12]\d{3}\b(\s*[-–—]\s*([12]\d{3})?)?/gi, '')
        .replace(WORK_NUMBER, '');

const trimmed = (text: string) => text.replace(/\s+/g, ' ').replace(/^[\s,;:.·-]+|[\s,;:.·-]+$/g, '');

const capitalise = (word: string) => word[0].toUpperCase() + word.slice(1).toLowerCase();

const isNumeral = (word: string) => /^[IVX]{2,}$/.test(word);

function tidyTitle(text: string): string {
    const title = trimmed(text);
    if (title !== title.toUpperCase()) return title;
    return title.replace(/\p{L}[\p{L}’']*/gu, word => (isNumeral(word) ? word : capitalise(word)));
}

function tidyName(text: string): string {
    return trimmed(withoutNumbers(text).replace(/\.(?=\p{L})/gu, '. ')).replace(/\p{L}[\p{L}’']*/gu, (word, at: number) => {
        if (/^Mc\p{Lu}{2,}$/u.test(word)) return `Mc${capitalise(word.slice(2))}`;
        if (word.length < 2 || word !== word.toUpperCase() || (at > 0 && isNumeral(word))) return word;
        if (/^[OD][’']\p{L}/u.test(word)) return (word[0] === 'D' && at > 0 ? 'd' : word[0]) + word[1] + capitalise(word.slice(2));
        return at > 0 && PARTICLES.has(word.toLowerCase()) ? word.toLowerCase() : capitalise(word);
    });
}
