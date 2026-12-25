/** The settings that the player and the correction screen share. */
import * as alphaTab from '@coderline/alphatab';
import { type Look, looks, variablesOf } from './looks';
import { $, scriptUrl } from './page';

const fontUrl = () => `data:font/woff2;base64,${$('font').textContent}`;

/** Makes the music font available to buttons, under the name "Music". */
export const loadButtonFont = () => document.fonts.add(new FontFace('Music', `url(${fontUrl()})`));

export function soundFont(): Uint8Array {
    const text = atob($('soundfont').textContent!);
    const data = new Uint8Array(text.length);
    // More than a million bytes, so no function call for each one.
    for (let i = 0; i < text.length; i++) data[i] = text.charCodeAt(i);
    return data;
}

/** Changes the colours of the page. The score has to be drawn again after it. */
export function applyLook(settings: alphaTab.Settings, look: Look) {
    document.documentElement.setAttribute('style', variablesOf(look));
    const { text, staffLine, barNumber } = looks[look];
    const colour = (hex: string) => alphaTab.model.Color.fromJson(hex)!;
    const { resources } = settings.display;
    // Piano music often has two voices per staff. Draw both in black, not one in grey.
    resources.mainGlyphColor = resources.secondaryGlyphColor = resources.scoreInfoColor = resources.barSeparatorColor = colour(text);
    resources.staffLineColor = colour(staffLine);
    resources.barNumberColor = colour(barNumber);
}

/** alphaTab takes 120 for a score that begins without a tempo. Later changes in the score stay as they are. */
export function setStartTempo(score: alphaTab.model.Score, tempo: number | null) {
    const [first] = score.masterBars[0].tempoAutomations;
    if (tempo && first && !first.isVisible) first.value = tempo;
}

/** Hides the rests that only carry the names of chords in these bars, see placeNames(). */
export function hideNameRests(score: alphaTab.model.Score, bars: number[]) {
    const { BeatStyle, BeatSubElement, Color } = alphaTab.model;
    for (const bar of bars.flatMap(b => score.tracks.map(t => t.staves[0].bars[b]))) {
        const beats = bar.voices.map(v => v.beats).filter(some => some.some(b => b.hasChord) && some.every(b => b.isRest));
        // The last voice. Others can be real rests with a name.
        for (const beat of beats.at(-1) ?? []) {
            beat.style = new BeatStyle();
            for (const part of [BeatSubElement.StandardNotationRests, BeatSubElement.GuitarTabRests]) beat.style.colors.set(part, new Color(0, 0, 0, 0));
        }
    }
}

export function makeSettings(): alphaTab.Settings {
    const settings = new alphaTab.Settings();
    settings.core.enableLazyLoading = false;
    settings.core.engine = 'svg';
    // Everything comes from this one page: the app has no web server to load from.
    settings.core.scriptFile = scriptUrl($('alphatab').textContent!);
    settings.core.smuflFontSources = new Map([[alphaTab.FontFileFormat.Woff2, fontUrl()]]);
    settings.display.staveProfile = alphaTab.StaveProfile.Score;
    settings.display.padding = [12, 8];
    // As in songbooks: large and upright, to be read while playing.
    settings.display.resources.elementFonts.set(alphaTab.NotationElement.EffectChordNames, new alphaTab.model.Font('system-ui, sans-serif', 17, alphaTab.model.FontStyle.Plain, alphaTab.model.FontWeight.Bold));
    settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;
    settings.player.enableCursor = false;
    settings.player.enableUserInteraction = false;
    settings.player.scrollMode = alphaTab.ScrollMode.Off;
    if (!window.isSecureContext) settings.player.outputMode = alphaTab.PlayerOutputMode.WebAudioScriptProcessor;
    for (const element of ['ScoreTitle', 'ScoreSubTitle', 'ScoreArtist', 'ScoreAlbum', 'ScoreWords', 'ScoreMusic', 'ScoreWordsAndMusic', 'ScoreCopyright', 'TrackNames', 'GuitarTuning'] as const) {
        settings.notation.elements.set(alphaTab.NotationElement[element], false);
    }
    return settings;
}
