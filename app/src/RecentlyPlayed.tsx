import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Piece } from './library';
import { openPiece } from './PieceList';
import { colours } from './theme';

/** A row of cards to swipe through. */
export function RecentlyPlayed({ pieces }: { pieces: Piece[] }) {
    return (
        <FlatList
            horizontal
            data={pieces}
            keyExtractor={piece => piece.id}
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.cards}
            renderItem={({ item }) => (
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Play ${item.title} again`}
                    style={({ pressed }) => [styles.card, pressed && styles.pressed]}
                    onPress={() => openPiece(item)}
                >
                    <View style={styles.staff}>
                        {[0, 1, 2, 3, 4].map(line => (
                            <View key={line} style={styles.line} />
                        ))}
                    </View>
                    <View style={styles.words}>
                        <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
                    </View>
                    <Text style={styles.composer} numberOfLines={1}>{item.composer}</Text>
                </Pressable>
            )}
        />
    );
}

const styles = StyleSheet.create({
    cards: { gap: 10, paddingHorizontal: 16, paddingBottom: 8 },
    card: { width: 156, height: 118, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colours.line, backgroundColor: '#fff' },
    pressed: { opacity: 0.6 },
    staff: { gap: 4, marginBottom: 10 },
    line: { height: 1, backgroundColor: colours.line },
    words: { flex: 1 },
    title: { fontSize: 15, lineHeight: 19, fontWeight: '600', color: colours.text },
    composer: { fontSize: 13, color: colours.quiet }
});
