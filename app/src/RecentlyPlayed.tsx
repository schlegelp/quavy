import { THUMBNAIL } from '@quavy/score-view/messages';
import { FlatList, Image, Pressable, Text, View } from 'react-native';
import { Icon } from './Icon';
import { instrumentNames } from './InstrumentField';
import type { Piece } from './library';
import { openPiece } from './PieceList';
import { makeStyles, useColours } from './theme';
import { useSideScroll } from './touches';

/** A row of cards to swipe through. */
export function RecentlyPlayed({ pieces }: { pieces: Piece[] }) {
    const styles = useStyles();
    const colours = useColours();
    const sideScroll = useSideScroll();
    return (
        <FlatList
            horizontal
            {...sideScroll}
            data={pieces}
            keyExtractor={piece => piece.id}
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.cards}
            renderItem={({ item }) => (
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Play ${item.title} again, ${instrumentNames[item.instrument]}`}
                    style={({ pressed }) => [styles.card, pressed && styles.pressed]}
                    onPress={() => openPiece(item)}
                >
                    {item.thumbnail?.picture ? (
                        <Image source={{ uri: item.thumbnail.picture }} tintColor={colours.text} fadeDuration={0} style={styles.picture} />
                    ) : (
                        <View style={[styles.picture, styles.staff]}>
                            {[0, 1, 2, 3, 4].map(line => (
                                <View key={line} style={styles.line} />
                            ))}
                        </View>
                    )}
                    <View style={styles.words}>
                        <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
                    </View>
                    <View style={styles.below}>
                        <Text style={styles.composer} numberOfLines={1}>{item.composer}</Text>
                        <Icon name={item.instrument} colour={colours.quiet} size={18} />
                    </View>
                </Pressable>
            )}
        />
    );
}

const useStyles = makeStyles(colours => ({
    cards: { gap: 10, paddingHorizontal: 16, paddingBottom: 8 },
    card: { width: THUMBNAIL.width + 2, height: 142, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: colours.line, backgroundColor: colours.card },
    pressed: { opacity: 0.6 },
    picture: { width: THUMBNAIL.width, height: THUMBNAIL.height },
    staff: { paddingTop: THUMBNAIL.above, gap: THUMBNAIL.space - 1 },
    line: { height: 1, backgroundColor: colours.line },
    words: { flex: 1, paddingHorizontal: 12, paddingTop: 6 },
    title: { fontSize: 15, lineHeight: 19, fontWeight: '600', color: colours.text },
    below: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingBottom: 10 },
    composer: { flex: 1, fontSize: 13, color: colours.quiet }
}));
