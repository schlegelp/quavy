import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { ADD_BUTTON_SPACE, AddMenu } from '../../AddMenu';
import { addCollection, useCollections } from '../../collections';
import { attempt } from '../../dialogs';
import { Icon } from '../../Icon';
import { NameDialog } from '../../NameDialog';
import { colours } from '../../theme';

const countOf = (count: number) => (count === 1 ? '1 piece' : `${count} pieces`);

export default function Collections() {
    const collections = useCollections();
    const [isNaming, setNaming] = useState(false);

    const open = (name: string) => router.push({ pathname: '/collection', params: { name } });
    const create = (wanted: string) => {
        setNaming(false);
        attempt('Could not add the collection', () => open(addCollection(wanted)));
    };
    return (
        <View style={styles.screen}>
            <FlatList
                data={collections}
                keyExtractor={({ name }) => name}
                contentContainerStyle={{ paddingBottom: ADD_BUTTON_SPACE }}
                ListEmptyComponent={<Text style={styles.empty}>Group your pieces, for example for lessons or for Christmas. A piece can be in several collections. Tap + to start one.</Text>}
                renderItem={({ item: { name, count } }) => (
                    <Pressable accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.pressed]} onPress={() => open(name)}>
                        <Icon name="folder" colour={colours.accent} size={28} />
                        <View style={styles.words}>
                            <Text style={styles.name} numberOfLines={2}>{name}</Text>
                            <Text style={styles.count}>{countOf(count)}</Text>
                        </View>
                    </Pressable>
                )}
            />
            <AddMenu label="New collection" choices={[{ label: 'New collection', onPress: () => setNaming(true) }]} />
            {isNaming && <NameDialog title="New collection" action="Create" onDone={create} onCancel={() => setNaming(false)} />}
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 68, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colours.line },
    pressed: { opacity: 0.5 },
    words: { flex: 1, gap: 2 },
    name: { fontSize: 17, fontWeight: '600', color: colours.text },
    count: { fontSize: 14, color: colours.quiet },
    empty: { fontSize: 15, lineHeight: 22, color: colours.quiet, textAlign: 'center', maxWidth: 420, alignSelf: 'center', padding: 32 }
});
