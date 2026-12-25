import { router } from 'expo-router';
import type { ReactElement, Ref } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { ADD_BUTTON_SPACE } from './AddMenu';
import { attempt } from './dialogs';
import { Icon } from './Icon';
import { changePiece, isNew, type Piece } from './library';
import { ReadingStatus } from './ReadingStatus';
import { colours } from './theme';

/** A piece without a score yet opens its details, where the reading is shown. */
export const openPiece = ({ id, unread }: Piece) => router.push({ pathname: unread ? '/details/[id]' : '/piece/[id]', params: { id } });

interface Props {
    ref?: Ref<FlatList<Piece>>;
    pieces: Piece[];
    /** Shown when there are no pieces. */
    empty: string;
    /** For a collection in the user's own order. */
    isNumbered?: boolean;
    header?: ReactElement;
    footer?: ReactElement;
}

export function PieceList({ ref, pieces, empty, isNumbered, header, footer }: Props) {
    return (
        <FlatList
            ref={ref}
            contentContainerStyle={{ paddingBottom: ADD_BUTTON_SPACE }}
            data={pieces}
            keyExtractor={piece => piece.id}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={header}
            ListFooterComponent={footer}
            ListEmptyComponent={<Text style={styles.empty}>{empty}</Text>}
            renderItem={({ item, index }) => <Row piece={item} number={isNumbered ? index + 1 : undefined} />}
        />
    );
}

function Row({ piece, number }: { piece: Piece; number?: number }) {
    const { id, title, composer, favourite } = piece;
    return (
        <View style={styles.row}>
            {number !== undefined && <Text style={styles.number}>{number}</Text>}
            <Pressable accessibilityRole="button" style={({ pressed }) => [styles.piece, pressed && styles.pressed]} onPress={() => openPiece(piece)}>
                <Text style={styles.title} numberOfLines={2}>{title}</Text>
                {(isNew(piece) || !!composer) && (
                    <Text style={styles.quiet} numberOfLines={1}>
                        {isNew(piece) && <Text style={styles.new}>New</Text>}
                        {isNew(piece) && !!composer && '  ·  '}
                        {composer}
                    </Text>
                )}
                <ReadingStatus piece={piece} />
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
                accessibilityLabel={`Details of ${title}`}
                style={({ pressed }) => [styles.action, pressed && styles.pressed]}
                onPress={() => router.push({ pathname: '/details/[id]', params: { id } })}
            >
                <Text style={styles.dots}>⋯</Text>
            </Pressable>
        </View>
    );
}

const styles = StyleSheet.create({
    row: { flexDirection: 'row', paddingRight: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colours.line },
    piece: { flex: 1, paddingVertical: 14, paddingLeft: 16, gap: 2, minHeight: 64, justifyContent: 'center' },
    number: { alignSelf: 'center', minWidth: 38, fontSize: 15, color: colours.quiet, textAlign: 'right', fontVariant: ['tabular-nums'] },
    action: { width: 48, alignItems: 'center', justifyContent: 'center' },
    pressed: { opacity: 0.5 },
    title: { fontSize: 17, fontWeight: '600', color: colours.text },
    quiet: { fontSize: 14, color: colours.quiet },
    new: { fontWeight: '600', color: colours.accent },
    dots: { fontSize: 22, color: colours.quiet },
    empty: { fontSize: 15, lineHeight: 22, color: colours.quiet, textAlign: 'center', maxWidth: 420, alignSelf: 'center', padding: 32 }
});
