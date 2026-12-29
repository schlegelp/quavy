import { variablesOf } from '@quavy/score-view/looks';
import type { FromView, ToView } from '@quavy/score-view/messages';
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { useEffect, useRef, useState } from 'react';
import { WebView } from 'react-native-webview';
import page from '../assets/score-view.html';
import { isOwnPage } from './offline';
import { makeStyles, useLook } from './theme';

export interface ScoreViewProps {
    /** Called for each message. The first one is "ready"; reply to it with what to show. */
    onMessage(message: FromView, reply: (message: ToView) => void): void;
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

export function ScoreView({ onMessage }: ScoreViewProps) {
    const styles = useStyles();
    const view = useRef<WebView<object>>(null);
    const look = useLook();
    const isReady = useRef(false);
    const [content, setContent] = useState<string | null>(null);
    const [failure, setFailure] = useState<Error | null>(null);
    // A new key starts the page again if the phone shut it down to save memory.
    const [run, setRun] = useState(0);
    const restart = () => {
        isReady.current = false;
        setRun(n => n + 1);
    };

    useEffect(() => {
        // The page starts in the right colours. Later changes come as messages.
        loadPage().then(html => setContent(html.replace('<html ', `<html style="${variablesOf(look.shown)}" `)), setFailure);
    }, []);

    const send = (message: ToView) => view.current?.injectJavaScript(`receive(${JSON.stringify(message)});true;`);
    // Before the page is ready, it gets the look together with the score.
    useEffect(() => {
        if (isReady.current) send({ type: 'look', look });
    }, [look]);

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
            onShouldStartLoadWithRequest={isOwnPage}
            mediaPlaybackRequiresUserAction={false}
            allowsInlineMediaPlayback
            // The page is our own, and iOS asks the user itself before the first use of the microphone.
            mediaCapturePermissionGrantType="grant"
            scrollEnabled={false}
            overScrollMode="never"
            setSupportMultipleWindows={false}
            textZoom={100}
            webviewDebuggingEnabled={__DEV__}
            onMessage={event => {
                isReady.current = true;
                onMessage(JSON.parse(event.nativeEvent.data) as FromView, send);
            }}
            onRenderProcessGone={restart}
            onContentProcessDidTerminate={restart}
        />
    );
}

const useStyles = makeStyles(colours => ({ view: { flex: 1, backgroundColor: colours.paper } }));
