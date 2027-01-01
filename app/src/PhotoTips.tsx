import { ScrollView, Text, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { makeStyles, useTexts } from './theme';

type Mistake = 'crooked' | 'cut' | 'neighbour' | 'shadow' | 'slanted';

const tips: { mistake: Mistake; title: string; text: string }[] = [
    { mistake: 'crooked', title: 'Keep it upright', text: 'The top of the page goes at the top, with the lines level.' },
    { mistake: 'cut', title: 'Get the whole page in', text: 'Fill the photo with the page, but don’t cut off any music.' },
    { mistake: 'neighbour', title: 'One page per photo', text: 'Keep the page next to it out of the photo.' },
    { mistake: 'shadow', title: 'Use even light', text: 'Avoid shadows from your hand or phone, and shiny spots.' },
    { mistake: 'slanted', title: 'Shoot from straight above', text: 'Press the page flat and hold the phone level with it.' }
];

/** How to take photos that can be read well. */
export function PhotoTips({ onClose }: { onClose(): void }) {
    const styles = useStyles();
    const texts = useTexts();
    const { top, bottom } = useSafeAreaInsets();
    // Clear of the system bars. Dialog has a padding of 24, but its KeyboardAvoidingView replaces the one at the
    // bottom with the height of the keyboard, so it is added here.
    const style = { flexShrink: 1, marginTop: top, marginBottom: 24 + bottom };
    return (
        <Dialog title="Tips for good photos" closeLabel="Close the tips" style={style} onClose={onClose}>
            {/* On its side, or with large text, a phone doesn't have room for all. */}
            <ScrollView style={styles.scroll} contentContainerStyle={styles.tips}>
                {tips.map(({ mistake, title, text }) => (
                    <View key={mistake} accessible style={styles.tip}>
                        <Drawing of={mistake} />
                        <View style={styles.words}>
                            <Text style={texts.name}>{title}</Text>
                            <Text style={texts.quiet}>{text}</Text>
                        </View>
                    </View>
                ))}
            </ScrollView>
            <Button kind="main" label="Got it" onPress={onClose} />
        </Dialog>
    );
}

/** A small photo with the mistake in it. */
function Drawing({ of: mistake }: { of: Mistake }) {
    const styles = useStyles();
    return (
        <View>
            <View style={styles.photo}>
                <Sheet style={places[mistake]} />
                {mistake === 'neighbour' && <Sheet style={{ left: 42 }} />}
                {mistake === 'shadow' && <View style={styles.shadow} />}
            </View>
            <View style={styles.badge}>
                <View style={[styles.stroke, { transform: [{ rotate: '45deg' }] }]} />
                <View style={[styles.stroke, { transform: [{ rotate: '-45deg' }] }]} />
            </View>
        </View>
    );
}

/** Where the page is in the photo. */
const places: Record<Mistake, ViewStyle> = {
    crooked: { transform: [{ rotate: '16deg' }] },
    cut: { left: 22, top: 14 },
    neighbour: { left: -2 },
    shadow: {},
    slanted: { transform: [{ perspective: 90 }, { rotateX: '48deg' }] }
};

function Sheet({ style }: { style: ViewStyle }) {
    const styles = useStyles();
    return (
        <View style={[styles.sheet, style]}>
            {[0, 1, 2].map(staff => (
                <View key={staff} style={styles.staff}>
                    {[0, 1, 2, 3, 4].map(line => (
                        <View key={line} style={styles.line} />
                    ))}
                </View>
            ))}
        </View>
    );
}

const useStyles = makeStyles(colours => ({
    scroll: { flexGrow: 0, flexShrink: 1 },
    // With room for the last badge.
    tips: { gap: 14, paddingBottom: 4 },
    tip: { flexDirection: 'row', alignItems: 'center', gap: 16 },
    words: { flex: 1, gap: 2 },
    // Paper and table look the same in every look of the app, as in a real photo.
    photo: { width: 56, height: 68, borderRadius: 6, backgroundColor: '#a8957a', overflow: 'hidden' },
    sheet: { position: 'absolute', left: 8, top: 7, width: 40, height: 54, paddingHorizontal: 4, justifyContent: 'space-evenly', backgroundColor: '#ffffff' },
    staff: { gap: 1.5 },
    line: { height: 0.75, backgroundColor: '#55504a' },
    shadow: { position: 'absolute', left: 20, top: -20, width: 60, height: 110, backgroundColor: 'rgba(20, 16, 10, 0.55)', transform: [{ rotate: '28deg' }] },
    badge: { position: 'absolute', right: -6, bottom: -4, width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colours.paper, backgroundColor: '#b91c1c', alignItems: 'center', justifyContent: 'center' },
    stroke: { position: 'absolute', width: 9, height: 2, borderRadius: 1, backgroundColor: '#ffffff' }
}));
