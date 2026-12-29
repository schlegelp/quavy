import { Stack, useLocalSearchParams } from 'expo-router';
import { memo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { putInCollection } from '../collections';
import { attempt } from '../dialogs';
import { type Piece, search, usePieces } from '../library';
import { SearchField } from '../SearchField';
import { groupPieces } from '../sorting';
import { makeStyles, useTexts } from '../theme';

/** Puts pieces into a collection, or takes them out. Each tap counts at once. */
export default function Choose() {
    const { name } = useLocalSearchParams<{ name: string }>();
    const pieces = usePieces();
    const [query, setQuery] = useState('');
    const { bottom, left, right } = useSafeAreaInsets();
    return (
        <View style={{ flex: 1, paddingLeft: left, paddingRight: right }}>
            <Stack.Screen options={{ title: `Pieces in “${name}”` }} />
            <SearchField value={query} onChange={setQuery} placeholder="Search title or composer" />
            <FlatList
                data={groupPieces(search(pieces ?? [], query), 'title').flatMap(group => group.pieces)}
                keyExtractor={piece => piece.id}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingBottom: 24 + bottom }}
                renderItem={({ item }) => <Row piece={item} name={name} />}
            />
        </View>
    );
}

/** Drawn again only when its own piece changes. */
const Row = memo(function Row({ piece, name }: { piece: Piece; name: string }) {
    const styles = useStyles();
    const texts = useTexts();
    const { id, title, composer, collections } = piece;
    const isIn = collections.includes(name);
    return (
        <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: isIn }}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            onPress={() => attempt('Could not change the collection', () => putInCollection(id, name, !isIn))}
        >
            <View style={[styles.box, isIn && styles.checked]}>{isIn && <Text style={styles.tick}>✓</Text>}</View>
            <View style={styles.words}>
                <Text style={styles.title} numberOfLines={2}>{title}</Text>
                {!!composer && <Text style={texts.quiet} numberOfLines={1}>{composer}</Text>}
            </View>
        </Pressable>
    );
});

const useStyles = makeStyles(colours => ({
    row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colours.line },
    pressed: { opacity: 0.5 },
    box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colours.faint, alignItems: 'center', justifyContent: 'center' },
    checked: { borderColor: colours.fill, backgroundColor: colours.fill },
    tick: { fontSize: 15, lineHeight: 19, fontWeight: '700', color: colours.onFill },
    words: { flex: 1, gap: 2 },
    title: { fontSize: 17, color: colours.text }
}));
