import type { Colours } from '@quavy/score-view/looks';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { Button } from '../../Button';
import { readPhoto, usePiece } from '../../library';
import { makeStyles, useColours, useTexts } from '../../theme';

/** The photos of a scanned piece, one at a time. */
export default function PhotosScreen() {
    const styles = useStyles();
    const { id } = useLocalSearchParams<{ id: string }>();
    const scan = usePiece(id)?.scan;
    const insets = useSafeAreaInsets();
    const [page, setPage] = useState(1);
    if (!scan) return null;
    return (
        <View style={[styles.screen, { paddingLeft: insets.left, paddingRight: insets.right, paddingBottom: insets.bottom }]}>
            <Stack.Screen options={{ title: scan.photos > 1 ? `Page ${page} of ${scan.photos}` : 'Page' }} />
            {/* A new key also ends the zoom. */}
            <Photo key={page} id={id} page={page} turns={scan.turns?.[page - 1]} />
            {scan.photos > 1 && (
                <View style={styles.buttons}>
                    <View style={styles.button}>
                        <Button label="Previous" disabled={page === 1} onPress={() => setPage(page - 1)} />
                    </View>
                    <View style={styles.button}>
                        <Button label="Next" disabled={page === scan.photos} onPress={() => setPage(page + 1)} />
                    </View>
                </View>
            )}
        </View>
    );
}

/** A web page, because it brings zooming with two fingers on both kinds of phone. "show" gets the photo as a data URL. */
const pageWith = ({ panel: paper, text }: Colours) => `<!DOCTYPE html>
<!-- As in the score view: nothing may be loaded from the internet. -->
<meta http-equiv="Content-Security-Policy" content="default-src 'unsafe-inline' data: blob:">
<meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=8">
<style>
body { margin: 0; background: ${paper}; color: ${text}; font: 16px system-ui; text-align: center; }
div { position: relative; width: 100vw; overflow: hidden; }
img { position: absolute; left: 50%; top: 50%; }
</style>
<div></div>
<script>
function show(data, stored) {
    const image = new Image();
    image.onload = () => {
        const { naturalWidth: w, naturalHeight: h } = image;
        // As turnsOf() in photos.ts.
        const turns = stored ?? (w > h ? 3 : 0), isTurned = turns % 2 === 1;
        const box = document.querySelector('div');
        box.style.aspectRatio = isTurned ? h + '/' + w : w + '/' + h;
        image.style[isTurned ? 'height' : 'width'] = '100vw';
        image.style.transform = 'translate(-50%, -50%) rotate(' + turns * 90 + 'deg)';
        box.replaceChildren(image);
    };
    image.onerror = () => document.querySelector('div').replaceWith('This photo cannot be opened.');
    image.src = data;
}
</script>`;

function Photo({ id, page, turns }: { id: string; page: number; turns: number | undefined }) {
    const styles = useStyles();
    const texts = useTexts();
    const colours = useColours();
    const view = useRef<WebView<object>>(null);
    /** Undefined while it is loading, and null if it is missing. */
    const [data, setData] = useState<string | null>();
    // A new key starts the page again if the phone shut it down to save memory.
    const [run, setRun] = useState(0);

    useEffect(() => {
        let isOpen = true;
        // A photo can also be empty, for example if the phone went off while it was saved.
        const got = (found: string | null) => isOpen && setData(found || null);
        readPhoto(id, page).then(got, () => got(null));
        return () => void (isOpen = false);
    }, [id, page]);

    if (data === null) return <Text style={[texts.empty, styles.view]}>This page is missing.</Text>;
    if (data === undefined) return <View style={styles.view} />;
    return (
        <WebView<object>
            key={run}
            ref={view}
            style={styles.view}
            source={{ html: pageWith(colours) }}
            originWhitelist={['*']}
            setDisplayZoomControls={false}
            onLoadEnd={() => view.current?.injectJavaScript(`show(${JSON.stringify(data)}, ${turns ?? null});true;`)}
            onRenderProcessGone={() => setRun(n => n + 1)}
            onContentProcessDidTerminate={() => setRun(n => n + 1)}
        />
    );
}

const useStyles = makeStyles(colours => ({
    screen: { flex: 1, backgroundColor: colours.panel },
    view: { flex: 1, backgroundColor: colours.panel },
    buttons: { flexDirection: 'row', gap: 12, padding: 12 },
    button: { flex: 1 }
}));
