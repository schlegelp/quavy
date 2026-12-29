import { useIsFocused } from 'expo-router';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { Animated, I18nManager, PanResponder, type ViewStyle } from 'react-native';
import { canSwipe, isSideways, tabAfter } from './swipes';

interface Props {
    tabs: readonly string[];
    /** The one that this is the content of. */
    current: string;
    /** Shared by all of them. */
    slide: ReturnType<typeof createSlide>;
    onChange(tab: string): void;
    style?: ViewStyle;
    children: ReactNode;
}

/** How far a tab moves while it appears. */
const SHIFT = 50;

/** Where the tabs are, as one value for all of them: at 1, the second one can be seen, and the others can't. */
export const createSlide = () => ({ position: new Animated.Value(0), shown: null as number | null });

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

    const { tabs, current, slide } = props;
    const index = tabs.indexOf(current);
    // Only the tab that can be seen moves the position, and not while another screen is open above the tabs.
    const isFocused = useIsFocused();
    useLayoutEffect(() => {
        if (!isFocused) return;
        const from = slide.shown ?? index;
        slide.shown = index;
        // Always from right beside it, also if there is another tab between the two.
        slide.position.setValue(index - Math.sign(index - from));
        Animated.timing(slide.position, { toValue: index, duration: 150, useNativeDriver: true }).start();
    }, [isFocused, index, slide]);
    const around = (before: number, here: number, after: number) =>
        slide.position.interpolate({ inputRange: [index - 1, index, index + 1], outputRange: [before, here, after], extrapolate: 'clamp' });
    const shift = I18nManager.isRTL ? -SHIFT : SHIFT;

    return (
        <Animated.View style={[style, { opacity: around(0, 1, 0), transform: [{ translateX: around(shift, 0, -shift) }] }]} {...responder.panHandlers}>
            {children}
        </Animated.View>
    );
}
