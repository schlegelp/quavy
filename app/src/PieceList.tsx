import { router } from 'expo-router';
import { memo, type ReactElement, type Ref, useState } from 'react';
import { FlatList, type FlatListProps, Pressable, StyleSheet, Text, View } from 'react-native';
import { ADD_BUTTON_SPACE } from './AddMenu';
import { attempt } from './dialogs';
import { Icon } from './Icon';
import { instrumentNames } from './InstrumentField';
import { changePiece, isNew, isUnclear, type Piece } from './library';
import { type OpenMenu, PieceMenu } from './PieceMenu';
import { ReadingStatus } from './ReadingStatus';
import { makeStyles, useColours, useTexts } from './theme';

/** A piece without a score yet opens its details, where the reading is shown. So does one with photos that were hard to read, until it is played. */
export const openPiece = (piece: Piece) =>
    router.push({ pathname: piece.unread || (isUnclear(piece) && !piece.lastOpened) ? '/details/[id]' : '/piece/[id]', params: { id: piece.id } });

interface Props {
    ref?: Ref<FlatList<Piece>>;
    pieces: Piece[];
    /** Shown when there are no pieces. */
    empty: string;
    /** For a collection in the user's own order. */
    isNumbered?: boolean;
    header?: ReactElement;
    footer?: ReactElement;
    /** Room at the top, for something that lies above the list. */
    top?: number;
    onScroll?: FlatListProps<Piece>['onScroll'];
}

export function PieceList({ ref, pieces, empty, isNumbered, header, footer, top, onScroll }: Props) {
    const texts = useTexts();
    const [menu, setMenu] = useState<OpenMenu | null>(null);
    return (
        <>
            <FlatList
                ref={ref}
                contentContainerStyle={{ paddingTop: top, paddingBottom: ADD_BUTTON_SPACE }}
                onScroll={onScroll}
                scrollEventThrottle={16}
                data={pieces}
                keyExtractor={piece => piece.id}
                keyboardShouldPersistTaps="handled"
                ListHeaderComponent={header}
                ListFooterComponent={footer}
                ListEmptyComponent={<Text style={texts.empty}>{empty}</Text>}
                renderItem={({ item, index }) => <Row piece={item} number={isNumbered ? index + 1 : undefined} onMenu={setMenu} />}
            />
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
    row: { flexDirection: 'row', paddingRight: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colours.line },
    piece: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingLeft: 16, minHeight: 64 },
    words: { flex: 1, gap: 2 },
    number: { alignSelf: 'center', minWidth: 38, fontSize: 15, color: colours.quiet, textAlign: 'right', fontVariant: ['tabular-nums'] },
    action: { width: 48, alignItems: 'center', justifyContent: 'center' },
    pressed: { opacity: 0.5 },
    new: { fontWeight: '600', color: colours.accent },
    dots: { fontSize: 22, color: colours.quiet }
}));
