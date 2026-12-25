import { type ComponentRef, memo, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, PanResponder, ScrollView, StyleSheet, View } from 'react-native';
import { makeStyles } from './theme';

interface Item {
    id: string;
    /** For screen readers. */
    title: string;
}

interface Props<T extends Item> {
    items: T[];
    /** All rows are this high. */
    rowHeight: number;
    renderItem(item: T, index: number): ReactNode;
    /** Called when a row was dropped in a new place. Returns false if that could not be saved. */
    onChange(ids: string[]): boolean;
}

const HANDLE = 60;
/** This close to the edge, the list scrolls while a row is dragged there. */
const EDGE = 60;

/**
 * A list whose rows can be dragged up and down by a handle. The handles are
 * only drawn in the rows. The touches go to a strip above the list, because a
 * list takes over quick movements that start inside it.
 */
export function SortableList<T extends Item>(props: Props<T>) {
    const styles = useStyles();
    const { items, rowHeight, renderItem } = props;
    const [ids, setIds] = useState(() => items.map(i => i.id));
    const [dragged, setDragged] = useState<string | null>(null);
    const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
    /** Where the dragged row is, from the top of the list. */
    const [y] = useState(() => new Animated.Value(0));
    /** What a drag needs to know at any moment, without waiting for the list to be drawn again. */
    const now = useRef({ ids, offset: 0, height: 0, onChange: props.onChange, end: () => {} }).current;
    now.onChange = props.onChange;

    const move = (id: string, to: number) => {
        const place = Math.max(0, Math.min(now.ids.length - 1, to));
        if (now.ids[place] === id) return false;
        const others = now.ids.filter(other => other !== id);
        others.splice(place, 0, id);
        now.ids = others;
        setIds(others);
        return true;
    };
    /** Keeps the new order, or goes back to the one from before if it could not be saved. */
    const save = (before: string[]) => {
        if (now.ids.every((id, i) => id === before[i]) || now.onChange(now.ids)) return;
        now.ids = before;
        setIds(before);
    };
    const [moveTo] = useState(() => (id: string, to: number) => {
        const before = now.ids;
        if (move(id, to)) save(before);
    });

    const [pan] = useState(() => {
        let id = '';
        let before = now.ids;
        /** From the top of the visible part to the finger: where the drag began, and now. */
        let start = 0;
        let finger = 0;
        /** From the top of the row to the finger. */
        let grip = 0;
        /** A mere touch must not move anything, also near the edge. */
        let hasMoved = false;
        let timer: ReturnType<typeof setInterval> | undefined;

        const follow = () => {
            const place = finger + now.offset - grip;
            y.setValue(place);
            move(id, Math.round(place / rowHeight));
        };
        const scroll = () => {
            if (!hasMoved) return;
            const pull = finger < EDGE ? finger - EDGE : Math.max(0, finger - now.height + EDGE);
            const last = Math.max(0, now.ids.length * rowHeight - now.height);
            const offset = Math.max(0, Math.min(last, now.offset + pull / 5));
            if (offset === now.offset) return;
            now.offset = offset;
            scroller.current?.scrollTo({ y: offset, animated: false });
            follow();
        };
        const end = () => {
            if (!timer) return;
            clearInterval(timer);
            timer = undefined;
            setDragged(null);
            save(before);
        };
        now.end = end;
        const rowAt = (place: number) => Math.floor((place + now.offset) / rowHeight);
        return PanResponder.create({
            onStartShouldSetPanResponder: event => rowAt(event.nativeEvent.locationY) < now.ids.length,
            onPanResponderTerminationRequest: () => false,
            onPanResponderGrant: event => {
                start = finger = event.nativeEvent.locationY;
                hasMoved = false;
                const row = rowAt(start);
                before = now.ids;
                id = now.ids[row];
                grip = start + now.offset - row * rowHeight;
                y.setValue(row * rowHeight);
                setDragged(id);
                // The list may still be gliding. This stops it.
                scroller.current?.scrollTo({ y: now.offset, animated: false });
                timer = setInterval(scroll, 16);
            },
            onPanResponderMove: (_event, { dy }) => {
                finger = start + dy;
                hasMoved ||= Math.abs(dy) > 8;
                follow();
            },
            onPanResponderRelease: end,
            onPanResponderTerminate: end
        });
    });

    // The screen can close in the middle of a drag.
    useEffect(() => () => now.end(), []);

    return (
        <View style={styles.frame} onLayout={event => (now.height = event.nativeEvent.layout.height)}>
            <ScrollView
                ref={scroller}
                scrollEventThrottle={16}
                onScroll={event => {
                    // While a row is dragged, the drag decides, and this would come too late.
                    if (!dragged) now.offset = Math.max(0, event.nativeEvent.contentOffset.y);
                }}
                contentContainerStyle={{ height: ids.length * rowHeight }}
            >
                {items.map(item => (
                    <Row
                        key={item.id}
                        item={item}
                        index={ids.indexOf(item.id)}
                        height={rowHeight}
                        dragged={dragged === item.id ? y : null}
                        renderItem={renderItem}
                        onMove={moveTo}
                    />
                ))}
            </ScrollView>
            <View {...pan.panHandlers} style={styles.strip} importantForAccessibility="no" />
        </View>
    );
}

interface RowProps<T extends Item> {
    item: T;
    index: number;
    height: number;
    /** Where the row is while it is dragged, from the top of the list. */
    dragged: Animated.Value | null;
    renderItem(item: T, index: number): ReactNode;
    onMove(id: string, to: number): void;
}

/** During a drag, only the rows that change places are drawn again. */
const Row = memo(SortableRow) as typeof SortableRow;

function SortableRow<T extends Item>({ item, index, height, dragged, renderItem, onMove }: RowProps<T>) {
    const styles = useStyles();
    const place = index * height;
    const [y] = useState(() => new Animated.Value(place));
    const isPlaced = useRef(false);

    // Rows make room for the dragged one, which itself settles when it is dropped.
    useLayoutEffect(() => {
        if (dragged) return () => dragged.stopAnimation(value => y.setValue(value));
        if (!isPlaced.current) {
            isPlaced.current = true;
            return;
        }
        const settle = Animated.timing(y, { toValue: place, duration: 160, useNativeDriver: false });
        settle.start();
        return () => settle.stop();
    }, [place, dragged]);

    return (
        <Animated.View style={[styles.row, { height, transform: [{ translateY: dragged ?? y }] }, dragged && styles.dragged]}>
            <View style={styles.content}>{renderItem(item, index)}</View>
            <View
                accessible
                accessibilityLabel={`Move ${item.title}`}
                accessibilityActions={[
                    { name: 'up', label: 'Move up' },
                    { name: 'down', label: 'Move down' }
                ]}
                onAccessibilityAction={event => onMove(item.id, index + (event.nativeEvent.actionName === 'up' ? -1 : 1))}
                style={styles.handle}
            >
                {[0, 1, 2].map(line => (
                    <View key={line} style={styles.line} />
                ))}
            </View>
        </Animated.View>
    );
}

const useStyles = makeStyles(colours => ({
    frame: { flex: 1 },
    strip: { position: 'absolute', top: 0, bottom: 0, right: 0, width: HANDLE },
    row: {
        position: 'absolute',
        left: 0,
        right: 0,
        flexDirection: 'row',
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderColor: colours.line,
        backgroundColor: colours.paper
    },
    dragged: { zIndex: 1, backgroundColor: colours.card, boxShadow: '0 3px 12px rgba(0, 0, 0, 0.2)' },
    content: { flex: 1, justifyContent: 'center' },
    handle: { width: HANDLE, alignItems: 'center', justifyContent: 'center', gap: 4 },
    line: { width: 20, height: 2, borderRadius: 1, backgroundColor: colours.quiet }
}));
