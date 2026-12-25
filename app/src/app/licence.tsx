import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { FlatList, StyleSheet, Text } from 'react-native';
import { libraries, texts } from '../../assets/licences.json';
import { paragraphs } from '../credits';
import { colours, emptyStyle, usePagePadding } from '../theme';

export default function Licence() {
    const { name } = useLocalSearchParams<{ name: string }>();
    const padding = usePagePadding();
    const library = libraries.find(l => l.name === name);
    // A list, because the longest text has thousands of lines.
    const lines = useMemo(() => (library ? paragraphs(texts[library.text]) : []), [library]);
    return (
        <>
            <Stack.Screen options={{ title: name }} />
            <FlatList
                data={lines}
                keyExtractor={(_, i) => String(i)}
                contentContainerStyle={{ paddingTop: 16, ...padding }}
                ListEmptyComponent={<Text style={emptyStyle}>There is no licence with this name.</Text>}
                renderItem={({ item }) => (
                    <Text selectable style={styles.text}>
                        {item}
                    </Text>
                )}
            />
        </>
    );
}

const styles = StyleSheet.create({ text: { marginBottom: 10, fontSize: 14, lineHeight: 20, color: colours.text } });
