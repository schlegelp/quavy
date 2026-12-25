import { Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goBack } from '../actions';
import { Button } from '../Button';
import { arrange, useCollection } from '../collections';
import { attempt } from '../dialogs';
import { SortableList } from '../SortableList';
import { colours } from '../theme';

/** Changes the order of the pieces in a collection. Each change counts at once. */
export default function Arrange() {
    const { name } = useLocalSearchParams<{ name: string }>();
    const { pieces, isArranged } = useCollection(name);
    const { bottom, left, right } = useSafeAreaInsets();
    const save = (order?: string[]) => attempt('Could not save the order', () => arrange(name, order));
    return (
        <View style={{ flex: 1, paddingBottom: bottom, paddingLeft: left, paddingRight: right }}>
            <Stack.Screen options={{ title: `Order of “${name}”` }} />
            <Text style={styles.hint}>Drag the pieces by their handles.</Text>
            <SortableList
                items={pieces.map(piece => ({ ...piece, label: piece.title }))}
                rowHeight={64}
                onChange={save}
                renderItem={({ title, composer }, index) => (
                    <View style={styles.piece}>
                        <Text style={styles.number}>{index + 1}</Text>
                        <View style={styles.words}>
                            <Text style={styles.title} numberOfLines={1}>{title}</Text>
                            {!!composer && <Text style={styles.quiet} numberOfLines={1}>{composer}</Text>}
                        </View>
                    </View>
                )}
            />
            {isArranged && (
                <View style={styles.actions}>
                    <Button label="Sort from A to Z" onPress={() => save() && goBack()} />
                </View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    hint: { padding: 16, fontSize: 15, color: colours.quiet },
    piece: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16 },
    number: { minWidth: 22, fontSize: 15, color: colours.quiet, textAlign: 'right', fontVariant: ['tabular-nums'] },
    words: { flex: 1, gap: 2 },
    title: { fontSize: 17, fontWeight: '600', color: colours.text },
    quiet: { fontSize: 14, color: colours.quiet },
    actions: { padding: 12, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colours.line }
});
