import Constants from 'expo-constants';
import { router } from 'expo-router';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../Button';
import { type Credit, credits, SOURCE } from '../credits';
import { messageOf, tell } from '../dialogs';
import { colours, nameStyle, quietStyle } from '../theme';

const open = (url: string) => Linking.openURL(url).catch(error => tell('Could not open the website', messageOf(error)));
const showLicence = (name: string) => router.push({ pathname: '/licence', params: { name } });

export default function About() {
    const insets = useSafeAreaInsets();
    return (
        <ScrollView contentContainerStyle={[styles.page, { paddingLeft: 16 + insets.left, paddingRight: 16 + insets.right, paddingBottom: 24 + insets.bottom }]}>
            <View style={styles.item}>
                <Text style={styles.app}>Clefcatch {Constants.expoConfig?.version}</Text>
                <Text style={styles.text}>
                    Copyright © 2026 Philipp Schlegel. This is free software: you may use it, change it and pass it on under the terms of the GNU Affero
                    General Public License, version 3 (AGPL-3.0). It comes without any warranty.
                </Text>
                <View style={styles.links}>
                    <Link label="Source code" of="Clefcatch" onPress={() => open(SOURCE)} />
                    {/* homr has the same licence. */}
                    <Link label="Licence" of="Clefcatch" onPress={() => showLicence('homr')} />
                </View>
            </View>
            <Text style={styles.text}>Clefcatch would not exist without the work of many others, who share it with everyone. Thank you!</Text>
            {credits.map(({ title, items }) => (
                <View key={title} style={styles.section}>
                    <Text accessibilityRole="header" style={styles.heading}>
                        {title}
                    </Text>
                    {items.map(item => (
                        <Item key={item.name} item={item} />
                    ))}
                </View>
            ))}
            <View style={styles.section}>
                <Text accessibilityRole="header" style={styles.heading}>
                    Other software
                </Text>
                <Text style={styles.text}>OpenCV, ONNX Runtime, React Native, Expo and many smaller libraries.</Text>
                <Button label="All libraries and licences" onPress={() => router.push('/licences')} />
            </View>
        </ScrollView>
    );
}

function Item({ item: { name, text, url, licence } }: { item: Credit }) {
    return (
        <View style={styles.item}>
            <Text style={nameStyle}>{name}</Text>
            <Text style={styles.text}>{text}</Text>
            <View style={styles.links}>
                <Link label="Website" of={name} onPress={() => open(url)} />
                {licence && <Link label="Licence" of={name} onPress={() => showLicence(licence)} />}
            </View>
        </View>
    );
}

function Link({ label, of, onPress }: { label: string; of: string; onPress(): void }) {
    return (
        <Pressable accessibilityRole="link" accessibilityLabel={`${label} of ${of}`} onPress={onPress} style={styles.link}>
            <Text style={styles.linkText}>{label}</Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    page: { paddingTop: 16, gap: 20 },
    app: { fontSize: 22, fontWeight: '700', color: colours.text },
    section: { gap: 12 },
    heading: { ...quietStyle, fontWeight: '600' },
    item: { gap: 4 },
    text: { fontSize: 15, lineHeight: 22, color: colours.text },
    links: { flexDirection: 'row', gap: 24 },
    link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
    linkText: { fontSize: 15, color: colours.accent }
});
