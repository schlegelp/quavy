import { type Ref, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Animated, type NativeScrollEvent, Text } from 'react-native';
import { ADD_BUTTON_SPACE } from './AddMenu';
import { makeStyles } from './theme';

const HEIGHT = 52;

export interface BubbleHandle {
    /** For the list: call it whenever it scrolls. */
    onScroll(event: NativeScrollEvent): void;
}

interface Props {
    ref: Ref<BubbleHandle>;
    /** Room at the top that has to stay free. */
    top: number;
    /** The name of the group at this height of the whole list. */
    groupAt(y: number): string;
}

/** Shows next to the scroll bar which group the list has reached, while it scrolls. */
export function IndexBubble({ ref, top, groupAt }: Props) {
    const styles = useStyles();
    const [name, setName] = useState('');
    const [y] = useState(() => new Animated.Value(0));
    const [opacity] = useState(() => new Animated.Value(0));
    const now = useRef({ isShown: false, timer: undefined as ReturnType<typeof setTimeout> | undefined }).current;
    useEffect(() => () => clearTimeout(now.timer), [now]);

    useImperativeHandle(ref, () => {
        const show = (isShown: boolean) => {
            if (isShown === now.isShown) return;
            now.isShown = isShown;
            Animated.timing(opacity, { toValue: isShown ? 1 : 0, duration: isShown ? 100 : 250, useNativeDriver: true }).start();
        };
        return {
            onScroll({ contentOffset, contentSize, layoutMeasurement: { height } }) {
                const end = contentSize.height - height;
                const part = end > 0 ? Math.max(0, Math.min(contentOffset.y / end, 1)) : 0;
                clearTimeout(now.timer);
                // It also comes here when the list jumps to its top.
                if (part === 0) return show(false);
                const bar = (height * height) / contentSize.height;
                const middle = part * (height - bar) + bar / 2;
                y.setValue(Math.max(top + 8, Math.min(middle - HEIGHT / 2, height - ADD_BUTTON_SPACE - HEIGHT)));
                // At the start this is the first row on the screen, and at the end the last one. So every group has its turn.
                setName(groupAt(contentOffset.y + part * height));
                show(true);
                now.timer = setTimeout(() => show(false), 900);
            }
        };
    });

    return (
        <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.bubble, { opacity, transform: [{ translateY: y }] }]}>
            <Text style={styles.name} maxFontSizeMultiplier={1.3}>{name}</Text>
        </Animated.View>
    );
}

const useStyles = makeStyles(colours => ({
    bubble: {
        position: 'absolute',
        top: 0,
        right: 16,
        height: HEIGHT,
        minWidth: HEIGHT,
        paddingHorizontal: 14,
        borderRadius: HEIGHT / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colours.fill,
        boxShadow: '0 3px 10px rgba(0, 0, 0, 0.25)'
    },
    name: { fontSize: 22, fontWeight: '700', color: colours.onFill }
}));
