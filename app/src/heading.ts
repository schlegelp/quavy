/** Finds the title and the composer among the lines of text above the music. */

/** Positions count in distances between two staff lines, from the left end of the top line of the first staff. */
export interface TextLine {
    text: string;
    /** How sure the text model is, from 0 to 1. */
    confidence: number;
    left: number;
    right: number;
    /** How far the middle of the text is above the staff. */
    above: number;
    height: number;
    /** Positive if the line falls towards the right. */
    slope: number;
}

export interface Heading {
    /** Length of the staff. */
    width: number;
    lines: TextLine[];
}

/** Either can be empty: a gap is easier to notice than a wrong name. */
export interface Names {
    title: string;
    composer: string;
}

const MUSIC = /(\b(music|musik|musique|musica|música|melod(y|ie|ia)|compos(ed|er|ta)|komponist|komponiert)\b|^\W*(words|lyrics)\s*(and|&)).*?(\b(by|von|par|de|di|da|por)\b|:)\s*/iu;
const BY = /(^|.*\P{L})by\s+|^(von|par)\s+/iu;
/** People who did something else than composing. */
const OTHERS = /^\W*(arr\b|arrang|bearb|transcri|trans[’'l]|übertr|edited|editor|ed\.|hrsg|herausg|revis|revid|words|lyric|text|worte|paroles|poem|gedicht|testo|letra|\w+ version)/iu;
/** Numbers of works, instruments and the like. */
const NO_NAME = /^\W*((op|opus|no|nr|n[°ºo]|bwv|kv|hob|woo|anh|rv)\b|(for|für|pour|per)\s|voice|piano|klavier|gesang|secondo|primo)/iu;
const NUMBER = /^\W*(op|opus|no|nr|n[°ºo])\b[\s.]*\d/iu;
const PARTICLES = new Set(['van', 'von', 'de', 'der', 'den', 'del', 'della', 'di', 'da', 'du', 'la', 'le', 'and', 'und', 'et', 'y', 'e', 'zu', 'by']);

/** Titles are at least this large, compared with the length of the staff. Tempo marks and names are smaller. */
const MIN_TITLE = 0.028;

const middle = (l: TextLine) => (l.left + l.right) / 2;
/** Titles in other scripts than Latin are left to the user, because these rules were never tried on them. */
const letters = (text: string) => text.match(/\p{Script=Latin}/gu)?.length ?? 0;

export function namesIn({ width, lines }: Heading): Names {
    // A shorter "staff" is a drawing or a table that was mistaken for one.
    if (width < 25) return { title: '', composer: '' };
    const rows = joinRows(lines.filter(l => l.confidence >= 0.6 && l.above > 0.3 && middle(l) > -0.08 * width && middle(l) < 1.08 * width)).sort((a, b) => b.above - a.above);
    const title = findTitle(rows, width);
    const rest = rows.filter(r => !title.includes(r));
    return { title: tidyTitle(title.map(r => r.text).join(' ')), composer: tidyName(findCredit(rest) || (title.length ? findName(rest, width) : '')) };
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
            // Shorter words are chord symbols, or signs such as 8va.
            /\p{Script=Latin}{3}/u.test(r.text) &&
            letters(r.text) >= 0.5 * r.text.replace(/\s/g, '').length &&
            r.height >= MIN_TITLE * width &&
            Math.abs(middle(r) - width / 2) < 0.2 * width &&
            !/^\s*\(/.test(r.text) &&
            !((MUSIC.test(r.text) || OTHERS.test(r.text)) && /\b(by|von|par)\b|:/i.test(r.text)) &&
            !NUMBER.test(r.text)
    );
    if (!candidates.length) return [];
    const best = candidates.reduce((a, b) => (b.height > a.height ? b : a));
    // Long titles go over several lines of the same size. Subtitles are smaller.
    const at = candidates.indexOf(best);
    const belongs = (a: TextLine, b: TextLine | undefined) => !!b && b.height > 0.85 * best.height && Math.abs(a.above - b.above) < 1.9 * best.height;
    let first = at;
    let last = at;
    while (belongs(candidates[first], candidates[first - 1])) first--;
    while (belongs(candidates[last], candidates[last + 1])) last++;
    return candidates.slice(first, last + 1);
}

/** Names after words such as "Music by", which can go on in the lines below. */
function findCredit(rows: TextLine[]): string {
    for (const pattern of [MUSIC, BY]) {
        for (const [i, row] of rows.entries()) {
            if (!pattern.test(row.text) || (pattern === BY && OTHERS.test(row.text))) continue;
            let names = row.text.replace(pattern, '\n').split('\n')[1].trim();
            let above = row;
            for (const next of rows.slice(i + 1)) {
                const isBelow = next.left < above.right && next.right > above.left;
                if (!isBelow) continue;
                const goesOn = !names || /(,|&|\b(and|und|et|y))$/i.test(names) || /^(&|(and|und|et|y)\s)/i.test(next.text);
                if (!goesOn || OTHERS.test(next.text) || above.above - next.above > 2.4 * above.height || letters(next.text) < 4) break;
                names = `${names} ${next.text}`.trim();
                above = next;
            }
            if (letters(names) >= 3) return names;
        }
    }
    return '';
}

/** Without such words, the composer usually stands alone at the right edge. */
function findName(rows: TextLine[], width: number): string {
    const isName = (text: string) =>
        letters(text) >= 4 && !/\d/.test(text) && text.split(/[\s.-]+/).every(word => !letters(word) || PARTICLES.has(word) || /^\P{L}*\p{Lu}/u.test(word));
    const row = rows.find(
        r =>
            r.right > 0.85 * width &&
            r.left > 0.5 * width &&
            r.confidence >= 0.7 &&
            !OTHERS.test(r.text) &&
            !NO_NAME.test(r.text) &&
            !/^(and|und|&)\s/i.test(r.text) &&
            isName(withoutYears(r.text))
    );
    return row?.text ?? '';
}

const withoutYears = (text: string) => text.replace(/\s*\(.*$|[\s,]*(\*|b\.|geb\.)?\s*\b1\d{3}\b.*$/i, '');

const capitalise = (word: string) => word[0].toUpperCase() + word.slice(1).toLowerCase();

function tidyTitle(text: string): string {
    const title = text.replace(/\s+/g, ' ').replace(/^[\s,;:.·-]+|[\s,;:.·-]+$/g, '');
    if (title !== title.toUpperCase()) return title;
    return title.replace(/\p{L}[\p{L}’']*/gu, word => (/^[IVX]{2,}$/.test(word) ? word : capitalise(word)));
}

function tidyName(text: string): string {
    return withoutYears(text)
        .replace(/\.(?=\p{L})/gu, '. ')
        .replace(/\s+/g, ' ')
        .replace(/^[\s,;:.·-]+|[\s,;:.·-]+$/g, '')
        .replace(/\p{L}[\p{L}’']*/gu, (word, at: number) => {
            if (/^Mc\p{Lu}{2,}$/u.test(word)) return `Mc${capitalise(word.slice(2))}`;
            if (word.length < 2 || word !== word.toUpperCase()) return word;
            return at > 0 && PARTICLES.has(word.toLowerCase()) ? word.toLowerCase() : capitalise(word);
        });
}
