import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { putInCollection } from '../collections';
import { attempt } from '../dialogs';
import { search, usePieces } from '../library';
import { colours, inputStyle } from '../theme';

/** Puts pieces into a collection, or takes them out. Each tap counts at once. */
export default function Choose() {
    const { name } = useLocalSearchParams<{ name: string }>();
    const pieces = usePieces();
    const [query, setQuery] = useState('');
    const { bottom, left, right } = useSafeAreaInsets();
    return (
        <View style={{ flex: 1, paddingLeft: left, paddingRight: right }}>
            <Stack.Screen options={{ title: `Pieces in “${name}”` }} />
            <TextInput
                style={[inputStyle, styles.search]}
                value={query}
                onChangeText={setQuery}
                placeholder="Search title or composer"
                placeholderTextColor={colours.quiet}
                autoCorrect={false}
                clearButtonMode="while-editing"
            />
            <FlatList
                data={search(pieces ?? [], query)}
                keyExtractor={piece => piece.id}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingBottom: 24 + bottom }}
                renderItem={({ item }) => {
                    const isIn = item.collections.includes(name);
                    return (
                        <Pressable
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: isIn }}
                            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                            onPress={() => attempt('Could not change the collection', () => putInCollection(item.id, name, !isIn))}
                        >
                            <View style={[styles.box, isIn && styles.checked]}>{isIn && <Text style={styles.tick}>✓</Text>}</View>
                            <View style={styles.words}>
                                <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
                                {!!item.composer && <Text style={styles.quiet} numberOfLines={1}>{item.composer}</Text>}
                            </View>
                        </Pressable>
                    );
                }}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    search: { margin: 12 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colours.line },
    pressed: { opacity: 0.5 },
    box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colours.faint, alignItems: 'center', justifyContent: 'center' },
    checked: { borderColor: colours.accent, backgroundColor: colours.accent },
    tick: { fontSize: 15, lineHeight: 19, fontWeight: '700', color: '#fff' },
    words: { flex: 1, gap: 2 },
    title: { fontSize: 17, color: colours.text },
    quiet: { fontSize: 14, color: colours.quiet }
});
