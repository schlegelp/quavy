import { router, Tabs } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../../Icon';
import { colours } from '../../theme';

export default function TabsLayout() {
    const { left, right } = useSafeAreaInsets();
    return (
        <Tabs
            // Margins, because padding would not move the "+" button.
            screenLayout={({ children }) => <View style={{ flex: 1, marginLeft: left, marginRight: right }}>{children}</View>}
            screenOptions={{
                headerStyle: { backgroundColor: colours.panel },
                headerTitleStyle: { color: colours.text },
                headerTitleAlign: 'left',
                sceneStyle: { backgroundColor: colours.paper },
                tabBarStyle: { backgroundColor: colours.panel, borderTopColor: colours.line },
                tabBarActiveTintColor: colours.accent,
                tabBarInactiveTintColor: colours.quiet
            }}
        >
            <Tabs.Screen
                name="index"
                options={{
                    title: 'Clefcatch',
                    tabBarLabel: 'Library',
                    tabBarIcon: ({ color }) => <Icon name="library" colour={color} />,
                    headerRight: () => (
                        <Pressable accessibilityRole="button" accessibilityLabel="About Clefcatch" onPress={() => router.push('/about')} style={[styles.about, { marginRight: right }]}>
                            <Text style={styles.aboutText}>About</Text>
                        </Pressable>
                    )
                }}
            />
            <Tabs.Screen name="favourites" options={{ title: 'Favourites', tabBarIcon: ({ color, focused }) => <Icon name={focused ? 'starFull' : 'star'} colour={color} /> }} />
            <Tabs.Screen name="collections" options={{ title: 'Collections', tabBarIcon: ({ color }) => <Icon name="folder" colour={color} /> }} />
        </Tabs>
    );
}

const styles = StyleSheet.create({
    about: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16 },
    aboutText: { fontSize: 16, color: colours.accent }
});
