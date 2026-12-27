/** Who made what Quavy is built on. The complete list of libraries is in assets/licences.json. */
export interface Credit {
    name: string;
    text: string;
    url: string;
    /** The name of the entry in assets/licences.json. */
    licence?: string;
}

/** homr asks for exactly these words. Our engine and its models come from there. */
const HOMR = 'Uses homr (https://github.com/liebharc/homr), licensed under AGPL-3.0';
const HOMR_MODELS = 'homr model weights by the homr contributors, https://github.com/liebharc/homr, licensed under CC BY-SA 4.0';

export const SOURCE = 'https://github.com/schlegelp/quavy';

export const credits: { title: string; items: Credit[] }[] = [
    {
        title: 'Reading sheet music',
        items: [
            { name: 'homr', text: `${HOMR}. The engine in this app is a version of it in another programming language.`, url: 'https://github.com/liebharc/homr', licence: 'homr' },
            { name: 'homr models', text: `${HOMR_MODELS}. They are unchanged.`, url: 'https://creativecommons.org/licenses/by-sa/4.0/', licence: 'homr model weights' },
            {
                name: 'PaddleOCR and RapidOCR',
                text: 'The models that read titles and composers are by the PaddleOCR project. RapidOCR converted them to the format that this app uses. Licensed under Apache 2.0.',
                url: 'https://github.com/RapidAI/RapidOCR',
                licence: 'PaddleOCR models and RapidOCR'
            }
        ]
    },
    {
        title: 'Showing and playing scores',
        items: [
            { name: 'alphaTab', text: 'Draws and plays the scores. By Daniel Kuschny and contributors, licensed under MPL-2.0.', url: 'https://alphatab.net', licence: 'alphaTab' },
            { name: 'Bravura', text: 'The music font, by Steinberg, licensed under the SIL Open Font License.', url: 'https://github.com/steinbergmedia/bravura', licence: 'Bravura' },
            {
                name: 'YDP Grand Piano',
                text: 'The piano. Recorded by Mikhail Krishtal and his team at Zenph Studios for One Laptop per Child, and made into an instrument by Roberto for the FreePats project. Licensed under CC BY 3.0. Shortened and evened out for this app.',
                url: 'https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html',
                licence: 'YDP Grand Piano'
            },
            {
                name: 'Spanish classical guitar and Ukulele',
                text: 'The nylon guitar by Roberto and the ukulele by Mateusz Dąbrowski, both for the FreePats project. Free for any use (CC0).',
                url: 'https://freepats.zenvoid.org/Guitar/acoustic-guitar.html',
                licence: 'Spanish classical guitar and Ukulele'
            },
            {
                name: 'FSS Steel-String Acoustic Guitar',
                text: 'The steel guitar. Recorded by Gary Campion of FlameStudios, and made into an instrument by Roberto for the FreePats project. Licensed under GPL 3.0 or later. Shortened and evened out for this app.',
                url: 'https://freepats.zenvoid.org/Guitar/steel-acoustic-guitar.html',
                licence: 'FSS Steel-String Acoustic Guitar'
            },
            { name: 'Sonivox', text: 'All other sounds, by Sonic Network, licensed under Apache 2.0.', url: 'https://android.googlesource.com/platform/external/sonivox', licence: 'Sonivox' }
        ]
    },
    {
        title: 'Example scores',
        items: [
            { name: 'Minuet in G major', text: 'Christian Petzold. Typed in by Forsythe9891, free for any use (CC0).', url: 'https://musescore.com/forsythe/scores/6180412' },
            { name: 'Prelude in C major', text: 'J. S. Bach. Typed in by Abelio, free for any use (CC0).', url: 'https://musescore.com/user/19750301/scores/3872551' },
            { name: 'Für Elise', text: 'Ludwig van Beethoven. Typed in by Conservatorio Almendralejo, free for any use (CC0).', url: 'https://musescore.com/user/25833366/scores/5938638' },
            { name: 'April', text: 'Pyotr Ilyich Tchaikovsky. From the Public-Domain Scores collection, free for any use (CC0).', url: 'https://github.com/learno/public-domain-scores' },
            { name: 'Greensleeves', text: 'Traditional, for guitar. Typed in by Aaron Fontaine for the Mutopia Project, in the public domain.', url: 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=109' },
            { name: 'Study in A major, Op. 60 No. 3', text: 'Matteo Carcassi, for guitar. Typed in by Jeff Covey for the Mutopia Project, in the public domain.', url: 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=14' }
        ]
    }
];

/**
 * Licences are often broken into short lines, which look ragged on a phone.
 * This joins the lines of running text and keeps lists, headings and tables.
 */
export function paragraphs(text: string): string[] {
    const result: string[] = [];
    let previous = '';
    for (const line of text.split('\n')) {
        const content = line.trim();
        const goesOn = previous.length > 50 && /^["“(]?[\p{L}\d]/u.test(content) && !/^(\(?\w{1,3}[.)]|copyright)\s/i.test(content);
        if (!content) previous = '';
        else {
            if (goesOn) result[result.length - 1] += ` ${content}`;
            else result.push(content);
            previous = content;
        }
    }
    return result;
}
