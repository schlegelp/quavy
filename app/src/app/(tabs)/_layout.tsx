import { router, Tabs } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TabTitle } from '../../TabTitle';
import { Icon } from '../../Icon';
import { createSlide, SwipeTabs } from '../../SwipeTabs';
import { useColours } from '../../theme';

export default function TabsLayout() {
    const colours = useColours();
    const { left, right } = useSafeAreaInsets();
    const [slide] = useState(createSlide);
    return (
        <Tabs
            // Margins, because padding would not move the "+" button.
            screenLayout={({ children, navigation, route }) => (
                <SwipeTabs tabs={navigation.getState().routeNames} current={route.name} slide={slide} onChange={tab => navigation.navigate(tab)} style={{ flex: 1, marginLeft: left, marginRight: right }}>
                    {children}
                </SwipeTabs>
            )}
            screenOptions={{
                headerStyle: { backgroundColor: colours.panel },
                headerTitle: ({ children }) => <TabTitle>{children}</TabTitle>,
                headerTitleAlign: 'left',
                sceneStyle: { backgroundColor: colours.paper },
                tabBarStyle: { backgroundColor: colours.panel, borderTopColor: colours.line },
                // Without the circle that Android draws around a pressed button. It goes over the edge of the bar. In a browser, the buttons are links.
                tabBarButton:
                    Platform.OS === 'web'
                        ? undefined
                        : ({ style, ...props }) => <Pressable {...props} ref={undefined} android_ripple={undefined} style={({ pressed }) => [style, pressed && { opacity: 0.5 }]} />,
                tabBarActiveTintColor: colours.accent,
                tabBarInactiveTintColor: colours.quiet
            }}
        >
            <Tabs.Screen
                name="index"
                options={{
                    title: 'Quavy',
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
