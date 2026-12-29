import { type Ref, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Animated, type NativeScrollEvent, Text } from 'react-native';
import { ADD_BUTTON_SPACE } from './AddMenu';
import { makeStyles } from './theme';

const HEIGHT = 52;
/** With less room, as on a phone on its side, the smallest movement would go too far. */
const MIN_ROOM = 100;
/** A finger that only taps moves a little too. */
const MIN_MOVE = 6;

export interface BubbleHandle {
    /** For the list: call it whenever it scrolls. */
    onScroll(event: NativeScrollEvent): void;
    /** And whenever the height of its content changes. */
    onContentHeight(height: number): void;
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
        /** How far the list is scrolled, from 0 to 1. */
        part: 0,
        y: 0,
        /** The finger on the bubble, where it came down, and how far the bubble is below it once it drags. */
        finger: null as { id: number | string; start: number; grip: number | null } | null,
        timer: undefined as ReturnType<typeof setTimeout> | undefined
    }).current;
    useEffect(() => () => clearTimeout(now.timer), [now]);
    useEffect(() => {
        Animated.timing(opacity, { toValue: isShown ? 1 : 0, duration: isShown ? 100 : 250, useNativeDriver: true }).start();
    }, [isShown, opacity]);

    // It moves between the bar at the top and the "+" button.
    const first = top + 8;
    const room = () => Math.max(0, now.height - ADD_BUTTON_SPACE - HEIGHT - first);
    const show = (part: number) => {
        now.part = part;
        now.y = first + part * room();
        y.setValue(now.y);
        // At the start this is the first row on the screen, and at the end the last one. So every group has its turn.
        setName(groupAt(part * (now.end + now.height)));
    };
    const hideSoon = () => {
        clearTimeout(now.timer);
        // Long enough to take hold of it.
        now.timer = setTimeout(() => setShown(false), 1000);
    };

    const setContentHeight = (height: number) => {
        const end = Math.max(0, height - now.height);
        if (end === now.end) return;
        now.end = end;
        // The heights of new rows were guessed. The list stays where the finger wants it.
        if (now.finger) onDrag(now.part * end);
    };

    useImperativeHandle(ref, () => ({
        onScroll({ contentOffset, contentSize, layoutMeasurement: { height } }) {
            now.height = height;
            setContentHeight(contentSize.height);
            // The bubble stays under the finger.
            if (now.finger) return;
            const part = now.end && between(0, contentOffset.y / now.end, 1);
            // It also comes here when the list jumps to its top.
            if (part === 0) {
                clearTimeout(now.timer);
                return setShown(false);
            }
            show(part);
            setShown(true);
            hideSoon();
        },
        onContentHeight: setContentHeight
    }));

    const drop = () => {
        now.finger = null;
        setDragged(false);
        hideSoon();
    };
    return (
        <Animated.View
            onStartShouldSetResponder={() => true}
            onResponderTerminationRequest={() => false}
            onResponderGrant={({ nativeEvent }) => {
                clearTimeout(now.timer);
                // It may have begun to fade.
                setShown(true);
                now.finger = { id: nativeEvent.identifier, start: nativeEvent.pageY, grip: null };
                // The list may still be gliding.
                onDrag(now.part * now.end);
            }}
            onResponderMove={({ nativeEvent }) => {
                const { finger } = now;
                // There can be others on the screen.
                const at = nativeEvent.touches.find(touch => touch.identifier === finger?.id)?.pageY;
                if (!finger || at === undefined || !room()) return;
                if (finger.grip === null) {
                    const moved = at - finger.start;
                    if (Math.abs(moved) < MIN_MOVE) return;
                    finger.grip = now.y - finger.start - Math.sign(moved) * MIN_MOVE;
                    setDragged(true);
                }
                const part = between(0, (finger.grip + at - first) / room(), 1);
                show(part);
                onDrag(part * now.end);
            }}
            onResponderRelease={drop}
            onResponderTerminate={drop}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            // What lies below it can be tapped again as soon as it is gone.
            style={[styles.bubble, { pointerEvents: isShown && room() > MIN_ROOM ? 'auto' : 'none', opacity, transform: [{ translateY: y }] }, isDragged && styles.dragged]}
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
