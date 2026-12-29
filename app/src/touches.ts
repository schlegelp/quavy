/** For parts of a tab that need sideways movements themselves. */
import { useEffect, useRef, useState } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { pauseSwipes } from './swipes';

/** Props for something whose touches must not change to another tab. */
export function useOwnTouches() {
    const release = useRef(() => {});
    const letGo = () => release.current();
    useEffect(() => letGo, []);
    return {
        onTouchStart() {
            letGo();
            release.current = pauseSwipes();
        },
        onTouchEnd: letGo,
        onTouchCancel: letGo
    };
}

/** Props for a row that scrolls sideways. If all of it fits on the screen, swipes on it are for the tabs. */
export function useSideScroll() {
    const [width, setWidth] = useState(0);
    const [content, setContent] = useState(0);
    const [isAway, setAway] = useState(false);
    const ownTouches = useOwnTouches();
    // Widths can be off by a tiny part of a pixel. If the content gets shorter, Android leaves the row where it was, and the user has to get back.
    const scrollEnabled = content > width + 1 || isAway;
    const follow = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => setAway(nativeEvent.contentOffset.x > 1);
    return {
        scrollEnabled,
        onLayout: ({ nativeEvent }: LayoutChangeEvent) => setWidth(nativeEvent.layout.width),
        onContentSizeChange: (contentWidth: number) => setContent(contentWidth),
        onScroll: follow,
        // The last movement may come too soon after the one before to be told.
        onScrollEndDrag: follow,
        onMomentumScrollEnd: follow,
        scrollEventThrottle: 16,
        ...(scrollEnabled && ownTouches)
    };
}
