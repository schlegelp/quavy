/** The settings that the player and the correction screen share. */
import * as alphaTab from '@coderline/alphatab';
import { $ } from './page';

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

export function makeSettings(): alphaTab.Settings {
    const settings = new alphaTab.Settings();
    settings.core.enableLazyLoading = false;
    settings.core.engine = 'svg';
    // Everything comes from this one page: the app has no web server to load from.
    settings.core.scriptFile = URL.createObjectURL(new Blob([$('alphatab').textContent!], { type: 'text/javascript' }));
    settings.core.smuflFontSources = new Map([[alphaTab.FontFileFormat.Woff2, fontUrl()]]);
    settings.display.staveProfile = alphaTab.StaveProfile.Score;
    settings.display.padding = [12, 8];
    // Piano music often has two voices per staff. Draw both in black, not one in grey.
    settings.display.resources.secondaryGlyphColor = settings.display.resources.mainGlyphColor;
    settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;
    settings.player.enableCursor = false;
    settings.player.enableUserInteraction = false;
    settings.player.scrollMode = alphaTab.ScrollMode.Off;
    if (!window.isSecureContext) settings.player.outputMode = alphaTab.PlayerOutputMode.WebAudioScriptProcessor;
    for (const element of ['ScoreTitle', 'ScoreSubTitle', 'ScoreArtist', 'ScoreAlbum', 'ScoreWords', 'ScoreMusic', 'ScoreWordsAndMusic', 'ScoreCopyright', 'TrackNames'] as const) {
        settings.notation.elements.set(alphaTab.NotationElement[element], false);
    }
    return settings;
}
