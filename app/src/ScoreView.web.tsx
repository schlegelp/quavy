import type { FromView } from '@clefcatch/score-view/messages';
import { Asset } from 'expo-asset';
import { useEffect, useRef } from 'react';
import page from '../assets/score-view.html';
import type { ScoreViewProps } from './ScoreView';

/** For trying the screens in a browser. */
export function ScoreView({ message, onMessage }: ScoreViewProps) {
    const frame = useRef<HTMLIFrameElement>(null);
    useEffect(() => {
        const receive = (event: MessageEvent<FromView>) => {
            const target = frame.current?.contentWindow;
            if (!target || event.source !== target) return;
            if (event.data.type === 'ready') target.postMessage(message, '*');
            onMessage(event.data);
        };
        window.addEventListener('message', receive);
        return () => window.removeEventListener('message', receive);
    });
    return <iframe ref={frame} title="Score" src={Asset.fromModule(page).uri} style={{ flex: 1, border: 0 }} />;
}
