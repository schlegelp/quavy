import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { importFiles } from '../actions';
import { ADD_BUTTON_SPACE, AddMenu } from '../AddMenu';
import { Button } from '../Button';
import { messageOf, tell } from '../dialogs';
import { addExamples } from '../examples';
import { type Piece, search, usePieces } from '../library';
import { ReadingStatus } from '../ReadingStatus';
import { colours, inputStyle } from '../theme';
import { engine } from '../../modules/clefcatch-engine';

const canScan = engine !== null;

const startImport = () => importFiles().catch(error => tell('Could not import', messageOf(error)));

export default function Library() {
    const pieces = usePieces();
    const [query, setQuery] = useState('');
    const insets = useSafeAreaInsets();
    const list = useRef<FlatList<Piece>>(null);
    const sides = { paddingLeft: insets.left, paddingRight: insets.right };

    if (!pieces) return null;
    if (!pieces.length) {
        return (
            <View style={[styles.empty, { paddingLeft: 32 + insets.left, paddingRight: 32 + insets.right }]}>
                <Text style={styles.title}>Your library is empty</Text>
                <Text style={styles.hint}>
                    {canScan && 'Scan printed piano music with the camera. '}You can also import MusicXML files (.mxl or .musicxml), which
                    MuseScore and most other notation programs can export.
                </Text>
                {canScan && <Button kind="main" label="Scan sheet music" onPress={() => router.push('/scan')} />}
                <Button kind={canScan ? 'plain' : 'main'} label="Import a file" onPress={startImport} />
                <Button label="Add example scores" onPress={() => addExamples().catch(error => tell('Could not add the examples', messageOf(error)))} />
            </View>
        );
    }
    const found = search(pieces, query);
    const scan = () => {
        // The new piece comes first in the list, and should be in view afterwards.
        setQuery('');
        list.current?.scrollToOffset({ offset: 0, animated: false });
        router.push('/scan');
    };
    return (
        <View style={[styles.screen, sides]}>
            <TextInput
                style={[inputStyle, styles.search]}
                value={query}
                onChangeText={setQuery}
                placeholder="Search title, composer or tag"
                placeholderTextColor={colours.quiet}
                autoCorrect={false}
                clearButtonMode="while-editing"
            />
            <FlatList
                ref={list}
                contentContainerStyle={{ paddingBottom: ADD_BUTTON_SPACE + insets.bottom }}
                data={found}
                keyExtractor={piece => piece.id}
                keyboardShouldPersistTaps="handled"
                ListEmptyComponent={<Text style={[styles.hint, styles.none]}>Nothing found.</Text>}
                renderItem={({ item }) => (
                    <View style={styles.row}>
                        <Pressable
                            accessibilityRole="button"
                            style={({ pressed }) => [styles.piece, pressed && styles.pressed]}
                            onPress={() => router.push({ pathname: item.unread ? '/details/[id]' : '/piece/[id]', params: { id: item.id } })}
                        >
                            <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
                            {!!(item.composer || item.tags.length) && (
                                <Text style={styles.quiet} numberOfLines={1}>
                                    {[item.composer, ...item.tags.map(tag => `#${tag}`)].filter(Boolean).join('  ')}
                                </Text>
                            )}
                            <ReadingStatus piece={item} />
                        </Pressable>
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Details of ${item.title}`}
                            style={({ pressed }) => [styles.more, pressed && styles.pressed]}
                            onPress={() => router.push({ pathname: '/details/[id]', params: { id: item.id } })}
                        >
                            <Text style={styles.dots}>⋯</Text>
                        </Pressable>
                    </View>
                )}
            />
            <AddMenu choices={[...(canScan ? [{ label: 'Scan sheet music', onPress: scan }] : []), { label: 'Import a file', onPress: startImport }]} />
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1 },
    empty: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16, padding: 32 },
    search: { margin: 12 },
    row: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colours.line },
    piece: { flex: 1, paddingVertical: 14, paddingLeft: 16, gap: 2, minHeight: 60, justifyContent: 'center' },
    more: { width: 56, alignItems: 'center', justifyContent: 'center' },
    pressed: { opacity: 0.5 },
    title: { fontSize: 17, fontWeight: '600', color: colours.text },
    quiet: { fontSize: 14, color: colours.quiet },
    hint: { fontSize: 15, lineHeight: 22, color: colours.quiet, textAlign: 'center', maxWidth: 420 },
    none: { alignSelf: 'center', padding: 24 },
    dots: { fontSize: 22, color: colours.quiet }
});
