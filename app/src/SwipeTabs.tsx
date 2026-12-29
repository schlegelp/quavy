import { useIsFocused } from 'expo-router';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, I18nManager, PanResponder, type ViewStyle } from 'react-native';
import { canSwipe, isSideways, tabAfter } from './swipes';

interface Props {
    tabs: readonly string[];
    /** The one that this is the content of. */
    current: string;
    onChange(tab: string): void;
    style?: ViewStyle;
    children: ReactNode;
}

const SHIFT = 50;

/** The tab that the user saw last. */
let before: string | null = null;
/** How visible each tab is. */
const all = new Set<Animated.Value>();

/**
 * The content of a tab. A swipe to the side leads to the next one, which slides in from there. The tabs
 * could do that by themselves, but with their headers, whose shadows Android draws as rectangles meanwhile.
 */
export function SwipeTabs({ style, children, ...props }: Props) {
    const now = useRef(props).current;
    Object.assign(now, props);
    const [responder] = useState(() => {
        /** One swipe, one tab. */
        let isDone = false;
        return PanResponder.create({
            onMoveShouldSetPanResponder: (_, movement) => canSwipe() && isSideways(movement),
            onPanResponderGrant: () => void (isDone = false),
            onPanResponderMove: (_, { dx }) => {
                const tab = isDone ? null : tabAfter(now.tabs, now.current, dx, I18nManager.isRTL);
                if (!tab) return;
                isDone = true;
                now.onChange(tab);
            }
        });
    });

    // Not while another screen is open above the tabs.
    const isFocused = useIsFocused();
    const [opacity] = useState(() => new Animated.Value(before === null ? 1 : 0));
    const [x] = useState(() => new Animated.Value(0));
    useLayoutEffect(() => {
        if (!isFocused) return;
        const { tabs, current } = now;
        const side = before === null ? 0 : Math.sign(tabs.indexOf(current) - tabs.indexOf(before));
        before = current;
        // The others wait out of sight. Otherwise they would flash up before they slide in.
        for (const other of all) if (other !== opacity) other.setValue(0);
        if (side === 0) return opacity.setValue(1);
        x.setValue(I18nManager.isRTL ? -side * SHIFT : side * SHIFT);
        const slide = { duration: 150, useNativeDriver: true };
        Animated.parallel([Animated.timing(opacity, { toValue: 1, ...slide }), Animated.timing(x, { toValue: 0, ...slide })]).start();
    }, [isFocused, now, opacity, x]);
    useEffect(() => {
        all.add(opacity);
        return () => void all.delete(opacity);
    }, [opacity]);

    return (
        <Animated.View style={[style, { opacity, transform: [{ translateX: x }] }]} {...responder.panHandlers}>
            {children}
        </Animated.View>
    );
}
