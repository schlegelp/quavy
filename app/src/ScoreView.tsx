import type { FromView, ToView } from '@clefcatch/score-view/messages';
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import page from '../assets/score-view.html';
import { colours } from './theme';

export interface ScoreViewProps {
    /** What to show. The score view asks for it as soon as it is ready. */
    message: ToView;
    onMessage(message: FromView): void;
}

let html: Promise<string> | null = null;

function loadPage(): Promise<string> {
    html ??= Asset.fromModule(page)
        .downloadAsync()
        .then(asset => new File(asset.localUri!).text())
        .catch(error => {
            html = null;
            throw error;
        });
    return html;
}

export function ScoreView({ message, onMessage }: ScoreViewProps) {
    const view = useRef<WebView<object>>(null);
    const [content, setContent] = useState<string | null>(null);
    const [failure, setFailure] = useState<Error | null>(null);
    // A new key starts the page again if the phone shut it down to save memory.
    const [run, setRun] = useState(0);

    useEffect(() => {
        loadPage().then(setContent, setFailure);
    }, []);

    if (failure) throw failure;
    if (content === null) return null;
    return (
        <WebView<object>
            key={run}
            ref={view}
            style={styles.view}
            // Phones allow the better audio path only for pages with a secure address.
            source={{ html: content, baseUrl: 'https://localhost/' }}
            originWhitelist={['*']}
            mediaPlaybackRequiresUserAction={false}
            allowsInlineMediaPlayback
            scrollEnabled={false}
            overScrollMode="never"
            setSupportMultipleWindows={false}
            textZoom={100}
            webviewDebuggingEnabled={__DEV__}
            onMessage={event => {
                const received = JSON.parse(event.nativeEvent.data) as FromView;
                if (received.type === 'ready') view.current?.injectJavaScript(`receive(${JSON.stringify(message)});true;`);
                onMessage(received);
            }}
            onRenderProcessGone={() => setRun(n => n + 1)}
            onContentProcessDidTerminate={() => setRun(n => n + 1)}
        />
    );
}

const styles = StyleSheet.create({ view: { flex: 1, backgroundColor: colours.paper } });
