import { type ReactNode, type Ref, useImperativeHandle, useRef, useState } from 'react';
import { Animated, Keyboard, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { createFolding } from './folding';
import { useColours } from './theme';

export interface FoldingHandle {
    /** For the list below: call it whenever it scrolls. */
    onScroll(event: NativeSyntheticEvent<NativeScrollEvent>): void;
}

interface Props {
    ref: Ref<FoldingHandle>;
    height: number;
    onHeight(height: number): void;
    children: ReactNode;
}

/**
 * Lies above a list, and slides away while the user scrolls down. The list
 * needs as much space at its top as the bar is high, and the view around both
 * has to hide what goes over its edge.
 */
export function FoldingBar({ ref, height, onHeight, children }: Props) {
    const colours = useColours();
    const [folding] = useState(createFolding);
    // From 0 to 1.
    const [away] = useState(() => new Animated.Value(0));
    const [isFolded, setFolded] = useState(false);
    const now = useRef(false);

    useImperativeHandle(ref, () => ({
        onScroll({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) {
            const next = folding.follow(contentOffset.y, contentSize.height - layoutMeasurement.height, height);
            if (next === now.current) return;
            now.current = next;
            setFolded(next);
            // Nobody should type into a field that is out of sight.
            if (next) Keyboard.dismiss();
            Animated.timing(away, { toValue: next ? 1 : 0, duration: 180, useNativeDriver: true }).start();
        }
    }));

    return (
        <Animated.View
            onLayout={({ nativeEvent }) => onHeight(nativeEvent.layout.height)}
            accessibilityElementsHidden={isFolded}
            importantForAccessibility={isFolded ? 'no-hide-descendants' : 'auto'}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: colours.paper, transform: [{ translateY: away.interpolate({ inputRange: [0, 1], outputRange: [0, -height] }) }] }}
        >
            {children}
        </Animated.View>
    );
}
