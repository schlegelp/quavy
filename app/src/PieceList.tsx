import { router } from 'expo-router';
import { memo, type ReactElement, type Ref, useImperativeHandle, useRef, useState } from 'react';
import { FlatList, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { ADD_BUTTON_SPACE } from './AddMenu';
import { attempt } from './dialogs';
import { Icon } from './Icon';
import { type BubbleHandle, IndexBubble } from './IndexBubble';
import { instrumentNames } from './InstrumentField';
import { changePiece, hasEmptyPages, isNew, isUnclear, type Piece } from './library';
import { type OpenMenu, PieceMenu } from './PieceMenu';
import { createPlaces } from './places';
import { ReadingStatus } from './ReadingStatus';
import type { Group } from './sorting';
import { makeStyles, useColours, useTexts } from './theme';

/** A piece without a score yet opens its details, where the reading is shown. So does one with photos that were hard to read, until the user wants to play it anyway. */
export const openPiece = (piece: Piece) =>
    router.push({ pathname: piece.unread || isUnclear(piece) ? '/details/[id]' : '/piece/[id]', params: { id: piece.id } });

/** A piece, or the heading of a group. */
interface ListRow {
    key: string;
    kind: string;
    group: string;
    piece?: Piece;
}

/** What decides how high the row of a piece is. Titles of about the same length mostly have the same number of lines. */
const kindOf = (piece: Piece) =>
    [Math.ceil(piece.title.length / 6), isNew(piece) || !!piece.composer, !!piece.unread || isUnclear(piece) || hasEmptyPages(piece)].join(' ');

const rowsOf = (groups: readonly Group[]): ListRow[] =>
    groups.flatMap(({ name, pieces }) => [
        ...(name ? [{ key: `group ${name}`, kind: 'heading', group: name }] : []),
        ...pieces.map(piece => ({ key: piece.id, kind: kindOf(piece), group: name, piece }))
    ]);

export interface ListHandle {
    scrollToTop(): void;
}

type Content =
    | {
          pieces: readonly Piece[];
          groups?: undefined;
          /** For a collection in the user's own order. */
          isNumbered?: boolean;
      }
    /** Groups get headings, and their names appear next to the scroll bar. */
    | { groups: readonly Group[]; pieces?: undefined; isNumbered?: undefined };

type Props = Content & {
    ref?: Ref<ListHandle>;
    /** Shown when there are no pieces. */
    empty: string;
    header?: ReactElement;
    footer?: ReactElement;
    /** Room at the top, for something that lies above the list. */
    top?: number;
    onScroll?(event: NativeSyntheticEvent<NativeScrollEvent>): void;
};

export function PieceList({ ref, pieces = [], groups, empty, isNumbered, header, footer, top = 0, onScroll }: Props) {
    const texts = useTexts();
    const styles = useStyles();
    const [menu, setMenu] = useState<OpenMenu | null>(null);
    const list = useRef<FlatList<ListRow>>(null);
    // After a jump, rows above the screen are drawn that had a guessed height. What is on the screen has to stay in place then.
    const [hasJumped, setJumped] = useState(false);
    useImperativeHandle(
        ref,
        () => ({
            scrollToTop() {
                setJumped(false);
                list.current?.scrollToOffset({ offset: 0, animated: false });
            }
        }),
        []
    );
    const bubble = useRef<BubbleHandle>(null);
    const rows = rowsOf(groups ?? [{ name: '', pieces }]);
    // The list itself only knows where rows were when it last drew them, which is wrong once they are in another order.
    const [places] = useState(createPlaces<ListRow>);
    const headerHeight = useRef(0);
    const { width, fontScale } = useWindowDimensions();
    const [measuredFor, setMeasuredFor] = useState({ width, fontScale });
    if (measuredFor.width !== width || measuredFor.fontScale !== fontScale) {
        setMeasuredFor({ width, fontScale });
        places.forget();
    }
    const setPlaces = () => places.set(rows, top + (header ? headerHeight.current : 0));
    setPlaces();
    return (
        <>
            <FlatList
                ref={list}
                contentContainerStyle={{ paddingTop: top, paddingBottom: ADD_BUTTON_SPACE }}
                onScroll={event => {
                    bubble.current?.onScroll(event.nativeEvent);
                    // There, new pieces should come into view.
                    if (event.nativeEvent.contentOffset.y <= 0) setJumped(false);
                    onScroll?.(event);
                }}
                onContentSizeChange={(_, height) => bubble.current?.onContentHeight(height)}
                maintainVisibleContentPosition={groups && hasJumped ? { minIndexForVisible: 0 } : undefined}
                scrollEventThrottle={16}
                data={rows}
                keyExtractor={row => row.key}
                // So it also knows how long it is, and can jump to rows that it has not drawn yet.
                getItemLayout={(_, index) => places.layoutOf(index)}
                keyboardShouldPersistTaps="handled"
                ListHeaderComponent={header && (
                    <View
                        onLayout={({ nativeEvent }) => {
                            headerHeight.current = nativeEvent.layout.height;
                            setPlaces();
                        }}
                    >
                        {header}
                    </View>
                )}
                ListFooterComponent={footer}
                ListEmptyComponent={<Text style={texts.empty}>{empty}</Text>}
                renderItem={({ item: { key, group, piece }, index }) => (
                    <View onLayout={({ nativeEvent }) => places.measured(key, nativeEvent.layout.height)}>
                        {piece ? <Row piece={piece} number={isNumbered ? index + 1 : undefined} onMenu={setMenu} /> : <Text accessibilityRole="header" style={styles.group}>{group}</Text>}
                    </View>
                )}
            />
            {groups && (
                <IndexBubble
                    ref={bubble}
                    top={top}
                    groupAt={y => places.rowAt(y)?.group ?? ''}
                    onDrag={y => {
                        setJumped(true);
                        list.current?.scrollToOffset({ offset: y, animated: false });
                    }}
                />
            )}
            {menu && <PieceMenu {...menu} onClose={() => setMenu(null)} />}
        </>
    );
}

/** Drawn again only when its own piece changes, not with every change in the library. */
const Row = memo(function Row({ piece, number, onMenu }: { piece: Piece; number?: number; onMenu(menu: OpenMenu): void }) {
    const styles = useStyles();
    const colours = useColours();
    const texts = useTexts();
    const { id, title, composer, favourite, instrument } = piece;
    return (
        <View style={styles.row}>
            {number !== undefined && <Text style={styles.number}>{number}</Text>}
            <Pressable accessibilityRole="button" style={({ pressed }) => [styles.piece, pressed && styles.pressed]} onPress={() => openPiece(piece)}>
                <Icon name={instrument} label={instrumentNames[instrument]} colour={colours.quiet} size={24} />
                <View style={styles.words}>
                    <Text style={texts.name} numberOfLines={2}>{title}</Text>
                    {(isNew(piece) || !!composer) && (
                        <Text style={texts.quiet} numberOfLines={1}>
                            {isNew(piece) && <Text style={styles.new}>New</Text>}
                            {isNew(piece) && !!composer && '  ·  '}
                            {composer}
                        </Text>
                    )}
                    <ReadingStatus piece={piece} />
                </View>
            </Pressable>
            <Pressable
                accessibilityRole="togglebutton"
                accessibilityLabel={`Favourite: ${title}`}
                accessibilityState={{ checked: !!favourite }}
                style={({ pressed }) => [styles.action, pressed && styles.pressed]}
                onPress={() => attempt('Could not save the favourite', () => changePiece(id, { favourite: !favourite }))}
            >
                <Icon name={favourite ? 'starFull' : 'star'} colour={favourite ? colours.accent : colours.faint} size={22} />
            </Pressable>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={`More for ${title}`}
                style={({ pressed }) => [styles.action, pressed && styles.pressed]}
                // A screen reader presses it without telling where.
                onPress={({ nativeEvent }) => onMenu({ piece, y: nativeEvent.pageY ?? 0 })}
            >
                <Text style={styles.dots}>⋯</Text>
            </Pressable>
        </View>
    );
});

const useStyles = makeStyles(colours => ({
    group: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 6, fontSize: 15, fontWeight: '700', color: colours.accent, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colours.line },
    row: { flexDirection: 'row', paddingRight: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colours.line },
    piece: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingLeft: 16, minHeight: 64 },
    words: { flex: 1, gap: 2 },
    number: { alignSelf: 'center', minWidth: 38, fontSize: 15, color: colours.quiet, textAlign: 'right', fontVariant: ['tabular-nums'] },
    action: { width: 48, alignItems: 'center', justifyContent: 'center' },
    pressed: { opacity: 0.5 },
    new: { fontWeight: '600', color: colours.accent },
    dots: { fontSize: 22, color: colours.quiet }
}));
