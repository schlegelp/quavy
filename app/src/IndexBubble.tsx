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
    /** The user wants the list to scroll there. */
    onDrag(y: number): void;
}

const between = (low: number, value: number, high: number) => Math.max(low, Math.min(value, high));

/** Shows next to the scroll bar which group the list has reached, while it scrolls. Dragging it scrolls quickly. */
export function IndexBubble({ ref, top, groupAt, onDrag }: Props) {
    const styles = useStyles();
    const [name, setName] = useState('');
    const [isShown, setShown] = useState(false);
    const [isDragged, setDragged] = useState(false);
    const [y] = useState(() => new Animated.Value(0));
    const [opacity] = useState(() => new Animated.Value(0));
    const now = useRef({
        /** The height of the list on the screen, and how far it can scroll. */
        height: 0,
        end: 0,
        /** Where the bubble is, and where it was and the finger too when the drag began. */
        y: 0,
        from: null as { y: number; finger: number } | null,
        timer: undefined as ReturnType<typeof setTimeout> | undefined
    }).current;
    useEffect(() => () => clearTimeout(now.timer), [now]);
    useEffect(() => {
        Animated.timing(opacity, { toValue: isShown ? 1 : 0, duration: isShown ? 100 : 250, useNativeDriver: true }).start();
    }, [isShown, opacity]);

    // It moves between the bar at the top and the "+" button.
    const first = top + 8;
    const room = () => Math.max(0, now.height - ADD_BUTTON_SPACE - HEIGHT - first);
    /** At the start this is the first row on the screen, and at the end the last one. So every group has its turn. */
    const nameAt = (part: number) => groupAt(part * (now.end + now.height));
    const moveTo = (next: number) => y.setValue((now.y = next));
    const hideSoon = () => {
        clearTimeout(now.timer);
        // Long enough to take hold of it.
        now.timer = setTimeout(() => setShown(false), 1500);
    };

    useImperativeHandle(ref, () => ({
        onScroll({ contentOffset, contentSize, layoutMeasurement: { height } }) {
            now.height = height;
            now.end = Math.max(0, contentSize.height - height);
            // The bubble stays under the finger.
            if (now.from) return;
            const part = now.end && between(0, contentOffset.y / now.end, 1);
            // It also comes here when the list jumps to its top.
            if (part === 0) {
                clearTimeout(now.timer);
                return setShown(false);
            }
            moveTo(first + part * room());
            setName(nameAt(part));
            setShown(true);
            hideSoon();
        }
    }));

    const drop = () => {
        now.from = null;
        setDragged(false);
        hideSoon();
    };
    return (
        <Animated.View
            // Without enough room, as on a phone on its side, the smallest movement would go too far.
            onStartShouldSetResponder={() => room() > 100}
            onResponderTerminationRequest={() => false}
            onResponderGrant={({ nativeEvent }) => {
                clearTimeout(now.timer);
                now.from = { y: now.y, finger: nativeEvent.pageY };
                setDragged(true);
            }}
            onResponderMove={({ nativeEvent }) => {
                if (!now.from) return;
                const next = between(first, now.from.y + nativeEvent.pageY - now.from.finger, first + room());
                const part = (next - first) / room();
                moveTo(next);
                setName(nameAt(part));
                onDrag(part * now.end);
            }}
            onResponderRelease={drop}
            onResponderTerminate={drop}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            // What lies below it can be tapped again as soon as it is gone.
            style={[styles.bubble, { pointerEvents: isShown ? 'auto' : 'none', opacity, transform: [{ translateY: y }] }, isDragged && styles.dragged]}
        >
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
    // Otherwise the finger would hide the letter.
    dragged: { right: 80 },
    name: { fontSize: 22, fontWeight: '700', color: colours.onFill }
}));
