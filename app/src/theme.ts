/** Colours, and styles that many screens share. */
import { type Colours, type Look, type LookChoice, looks } from '@quavy/score-view/looks';
import type { LookState, Marker } from '@quavy/score-view/messages';
import { useMemo } from 'react';
import { Appearance, StyleSheet, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { storage } from './storage';
import { createStore } from './store';

const file = 'look';

function readChoice(): LookChoice {
    const text = storage.readTextNow(file);
    return text && text in looks ? (text as Look) : 'auto';
}

const choice = createStore<LookChoice>(readChoice());

/** Dialogs follow too. The keyboard is an app of its own and goes by the phone. */
const tellPhone = (look: LookChoice) => Appearance.setColorScheme?.(look === 'auto' ? 'unspecified' : look === 'dark' ? 'dark' : 'light');
tellPhone(choice.get());

export function chooseLook(look: LookChoice) {
    storage.write(file, look);
    choice.set(look);
    tellPhone(look);
}

const markerFile = 'marker';
const markers: readonly string[] = ['line', 'notes', 'ball'] satisfies Marker[];
const savedMarker = storage.readTextNow(markerFile);
const marker = createStore(savedMarker && markers.includes(savedMarker) ? (savedMarker as Marker) : 'line');

export function chooseMarker(chosen: Marker) {
    storage.write(markerFile, chosen);
    marker.set(chosen);
}

export function useLook(): LookState {
    const chosen = choice.use();
    const place = marker.use();
    const isDark = useColorScheme() === 'dark';
    const shown = chosen !== 'auto' ? chosen : isDark ? 'dark' : 'light';
    return useMemo(() => ({ chosen, shown, marker: place }), [chosen, shown, place]);
}

export const useColours = (): Colours => looks[useLook().shown];

/** Like StyleSheet.create(), but for the colours of the moment. Returns a hook. */
export function makeStyles<T extends Parameters<typeof StyleSheet.create>[0]>(make: (colours: Colours) => T): () => T {
    const made = new Map<Colours, T>();
    return () => {
        const colours = useColours();
        let styles = made.get(colours);
        if (!styles) made.set(colours, (styles = StyleSheet.create(make(colours)) as T));
        return styles;
    };
}

export const useTexts = makeStyles(colours => ({
    /** A field to type in. */
    input: {
        minHeight: 48,
        paddingHorizontal: 14,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colours.line,
        backgroundColor: colours.card,
        fontSize: 16,
        color: colours.text
    },
    /** The name of a piece or collection in a list. */
    name: { fontSize: 17, fontWeight: '600', color: colours.text },
    /** Smaller text below or beside it. */
    quiet: { fontSize: 14, color: colours.quiet },
    /** Explains what to do. */
    hint: { fontSize: 15, lineHeight: 22, color: colours.quiet },
    /** Shown instead of a list without entries. */
    empty: { padding: 32, maxWidth: 420, alignSelf: 'center', fontSize: 15, lineHeight: 22, color: colours.quiet, textAlign: 'center' }
}));

/** Space around a page that scrolls, clear of cameras and system bars. */
export function usePagePadding() {
    const { left, right, bottom } = useSafeAreaInsets();
    return { paddingLeft: 16 + left, paddingRight: 16 + right, paddingBottom: 24 + bottom };
}
