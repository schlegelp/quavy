import type { FromView, ToView } from '@clefcatch/score-view/messages';
import { Asset } from 'expo-asset';
import { useEffect, useRef } from 'react';
import page from '../assets/score-view.html';
import type { ScoreViewProps } from './ScoreView';
import { useLook } from './theme';

/** For trying the screens in a browser. */
export function ScoreView({ onMessage }: ScoreViewProps) {
    const frame = useRef<HTMLIFrameElement>(null);
    const look = useLook();
    const isReady = useRef(false);
    const send = (message: ToView) => frame.current?.contentWindow?.postMessage(message, '*');
    // As on the phone.
    useEffect(() => {
        if (isReady.current) send({ type: 'look', look });
    }, [look]);
    useEffect(() => {
        const receive = (event: MessageEvent<FromView>) => {
            const target = frame.current?.contentWindow;
            if (!target || event.source !== target) return;
            isReady.current = true;
            onMessage(event.data, send);
        };
        window.addEventListener('message', receive);
        return () => window.removeEventListener('message', receive);
    });
    return <iframe ref={frame} title="Score" src={Asset.fromModule(page).uri} style={{ flex: 1, border: 0 }} />;
}
