import { router } from 'expo-router';
import { FlatList, Platform, Pressable, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { libraries } from '../../assets/licences.json';
import { makeStyles, useTexts } from '../theme';

/** Some are only in the Android version, and some only in the one for iPhones. */
const own = libraries.filter(({ only }) => !only || only === Platform.OS);

export default function Licences() {
    const styles = useStyles();
    const texts = useTexts();
    const insets = useSafeAreaInsets();
    return (
        <FlatList
            data={own}
            keyExtractor={library => library.name}
            contentContainerStyle={{ paddingLeft: insets.left, paddingRight: insets.right, paddingBottom: 24 + insets.bottom }}
            renderItem={({ item: { name, licence } }) => (
                <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/licence', params: { name } })} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                    <Text style={styles.name}>{name}</Text>
                    <Text style={texts.quiet}>{licence}</Text>
                </Pressable>
            )}
        />
    );
}

const useStyles = makeStyles(colours => ({
    row: { minHeight: 56, justifyContent: 'center', gap: 2, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colours.line },
    pressed: { backgroundColor: colours.panel },
    name: { fontSize: 16, color: colours.text }
}));
