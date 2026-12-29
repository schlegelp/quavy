import { Stack } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from './Button';
import { makeStyles } from './theme';

interface Props {
    title: string;
    /** What the user can choose. */
    choices: ReactNode;
    isReady: boolean;
    onAdd(): void;
    /** While the preview needs the whole screen. */
    isAlone?: boolean;
    /** The preview. */
    children: ReactNode;
}

/** For making a new piece from another one: choices, a preview, and a button that adds it to the library. */
export function PreviewLayout({ title, choices, isReady, onAdd, isAlone = false, children }: Props) {
    const styles = useStyles();
    const { bottom, left, right } = useSafeAreaInsets();
    const { width, height } = useWindowDimensions();
    const isWide = width > height;
    const button = <Button kind="main" label="Add to library" disabled={!isReady} onPress={onAdd} />;
    return (
        <View style={[styles.screen, isWide && styles.wide, { paddingBottom: bottom, paddingLeft: left, paddingRight: right }]}>
            <Stack.Screen options={{ title }} />
            {/* On a small phone, the choices scroll, so that there is room for the preview. */}
            <ScrollView style={[isWide ? styles.beside : [styles.above, { maxHeight: height * 0.4 }], isAlone && styles.away]} contentContainerStyle={styles.choices}>
                {choices}
                {isWide && button}
            </ScrollView>
            <View style={styles.score}>{children}</View>
            {!isWide && <View style={[styles.actions, isAlone && styles.away]}>{button}</View>}
        </View>
    );
}

const useStyles = makeStyles(colours => ({
    screen: { flex: 1 },
    wide: { flexDirection: 'row' },
    choices: { padding: 16, gap: 12 },
    above: { flexGrow: 0 },
    away: { display: 'none' },
    beside: { flexGrow: 0, width: 250 },
    score: { flex: 1, borderTopWidth: 1, borderColor: colours.line },
    actions: { padding: 12, backgroundColor: colours.panel }
}));
