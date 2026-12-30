/** Lays out a piece for paper, as a page of its own that needs no scripts. */
import * as alphaTab from '@coderline/alphatab';
import { loadScore, makeSettings } from './alphatab';
import { hasStrings, type ToView } from './messages';
import { $ } from './page';
import { addStrings, setInstrument, setStrumming } from './strings';
import { openStrummed } from './strum';
import { forPaper } from './unfold';

/** The width of A4 without the margins, in the units of a browser. On other paper, the lines grow or shrink with it. */
const WIDTH = 718;
/** The staves are then about 7 mm high, as in most piano music. */
const SCALE = 0.75;

/** A line of music, which must not be cut. */
interface Line {
    y: number;
    width: number;
    height: number;
    svg: string;
}

export async function layOut({ xml, mark, title, composer, instrument, settings }: Extract<ToView, { type: 'print' }>): Promise<string> {
    const strummed = hasStrings(instrument) ? openStrummed(xml, instrument) : null;
    const prepared = forPaper(strummed?.xml ?? xml, mark);
    const display = makeSettings();
    const { Color } = alphaTab.model;
    const black = new Color(0, 0, 0);
    const { resources } = display.display;
    for (const name of ['mainGlyphColor', 'secondaryGlyphColor', 'scoreInfoColor', 'barSeparatorColor', 'staffLineColor', 'barNumberColor'] as const) resources[name] = black;
    display.display.staveProfile = alphaTab.StaveProfile.Default;
    display.display.layoutMode = alphaTab.LayoutMode.Page;
    display.display.scale = SCALE;
    // Room for the brackets at the left.
    display.display.padding = [6, 2];
    display.notation.rhythmMode = alphaTab.TabRhythmMode.Hidden;
    display.notation.elements.set(alphaTab.NotationElement.EffectLyrics, settings.lyrics ?? true);
    const score = loadScore(hasStrings(instrument) ? addStrings(prepared, instrument) : prepared, display);
    setInstrument(score, instrument, settings.staves);
    if (strummed) setStrumming(score);
    const isChordsOnly = !!strummed && settings.melody === false;
    // Without a melody, the bars would be so narrow that the diagrams cover each other.
    if (isChordsOnly) display.display.barsPerRow = 4;
    // The chords are the first part.
    const tracks = score.tracks.map(t => t.index).slice(0, isChordsOnly ? 1 : undefined);
    return pageOf(title, composer, await draw(score, tracks, display));
}

function draw(score: alphaTab.model.Score, tracks: number[], settings: alphaTab.Settings): Promise<Line[]> {
    return new Promise((resolve, reject) => {
        const renderer = new alphaTab.rendering.ScoreRenderer(settings);
        const lines: Line[] = [];
        renderer.width = WIDTH;
        renderer.error.on(reject);
        renderer.partialLayoutFinished.on(({ id }) => renderer.renderResult(id));
        renderer.partialRenderFinished.on(({ y, width, height, renderResult }) => {
            if (renderResult) lines.push({ y, width, height, svg: String(renderResult) });
        });
        renderer.renderFinished.on(() => {
            resolve(lines.sort((a, b) => a.y - b.y));
            renderer.destroy();
        });
        renderer.renderScore(score, tracks);
    });
}

const escape = (text: string) => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

/** The size makes a line as wide as the paper. */
export const stretch = ({ svg, width, height }: Pick<Line, 'svg' | 'width' | 'height'>) => svg.replace(/<svg\b[^>]*>/, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" class="at-surface-svg">`);

export const pageOf = (title: string, composer: string, lines: Line[]) => `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:"><title>${escape(title)}</title><style>
@font-face { font-family: alphaTab; src: url(data:font/woff2;base64,${$('font').textContent}) format('woff2'); }
@page { margin: 14mm 10mm; @bottom-center { content: counter(page) ' / ' counter(pages); font: 9pt sans-serif; } }
body { margin: 0; color: #000; font-family: sans-serif; }
h1 { margin: 0; font-size: 20pt; line-height: 1.2; text-align: center; text-wrap: balance; }
p { margin: 4pt 0 0; font-size: 11pt; text-align: right; }
main { margin-top: 14pt; }
svg { display: block; width: 100%; height: auto; overflow: visible; break-inside: avoid; }
text { dominant-baseline: alphabetic; }
.at { font: normal 36px/1 alphaTab; }
</style></head><body><h1>${escape(title)}</h1>${composer && `<p>${escape(composer)}</p>`}<main>${lines.map(stretch).join('\n')}</main></body></html>`;
