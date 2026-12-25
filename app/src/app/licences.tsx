import { router } from 'expo-router';
import { FlatList, Pressable, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { libraries } from '../../assets/licences.json';
import { colours, quietStyle } from '../theme';

export default function Licences() {
    const insets = useSafeAreaInsets();
    return (
        <FlatList
            data={libraries}
            keyExtractor={library => library.name}
            contentContainerStyle={{ paddingLeft: insets.left, paddingRight: insets.right, paddingBottom: 24 + insets.bottom }}
            renderItem={({ item: { name, licence } }) => (
                <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/licence', params: { name } })} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                    <Text style={styles.name}>{name}</Text>
                    <Text style={quietStyle}>{licence}</Text>
                </Pressable>
            )}
        />
    );
}

const styles = StyleSheet.create({
    row: { minHeight: 56, justifyContent: 'center', gap: 2, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colours.line },
    pressed: { backgroundColor: colours.panel },
    name: { fontSize: 16, color: colours.text }
});
