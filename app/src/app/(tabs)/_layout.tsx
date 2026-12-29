import { router, Tabs } from 'expo-router';
import { Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HomeTitle } from '../../HomeTitle';
import { Icon } from '../../Icon';
import { SwipeTabs } from '../../SwipeTabs';
import { useColours } from '../../theme';

export default function TabsLayout() {
    const colours = useColours();
    const { left, right } = useSafeAreaInsets();
    return (
        <Tabs
            // Margins, because padding would not move the "+" button.
            screenLayout={({ children, navigation, route }) => (
                <SwipeTabs tabs={navigation.getState().routeNames} current={route.name} onChange={tab => navigation.navigate(tab)} style={{ flex: 1, marginLeft: left, marginRight: right }}>
                    {children}
                </SwipeTabs>
            )}
            screenOptions={{
                animation: 'shift',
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
                    title: 'Quavy',
                    headerTitle: () => <HomeTitle />,
                    tabBarLabel: 'Library',
                    tabBarIcon: ({ color }) => <Icon name="library" colour={color} />,
                    headerRight: () => (
                        <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={() => router.push('/settings')} style={({ pressed }) => [{ minWidth: 56, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginRight: right }, pressed && { opacity: 0.5 }]}>
                            <Icon name="settings" colour={colours.quiet} />
                        </Pressable>
                    )
                }}
            />
            <Tabs.Screen name="favourites" options={{ title: 'Favourites', tabBarIcon: ({ color, focused }) => <Icon name={focused ? 'starFull' : 'star'} colour={color} /> }} />
            <Tabs.Screen name="collections" options={{ title: 'Collections', tabBarIcon: ({ color }) => <Icon name="folder" colour={color} /> }} />
        </Tabs>
    );
}
