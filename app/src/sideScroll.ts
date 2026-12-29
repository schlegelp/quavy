import { useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';

/** For a row that scrolls sideways. If all of it fits on the screen, it must not keep swipes from the tabs. */
export function useSideScroll() {
    const [width, setWidth] = useState(0);
    const [content, setContent] = useState(0);
    return {
        // Widths can be off by a tiny part of a pixel.
        scrollEnabled: content > width + 1,
        onLayout: ({ nativeEvent }: LayoutChangeEvent) => setWidth(nativeEvent.layout.width),
        onContentSizeChange: (contentWidth: number) => setContent(contentWidth)
    };
}
