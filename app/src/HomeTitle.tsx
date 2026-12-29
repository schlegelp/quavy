import { Image, Platform, Text, View } from 'react-native';
import darkMark from '../assets/icon/mark-dark.png';
import mark from '../assets/icon/mark.png';
import { useColours, useLook } from './theme';

/** Headers are lower on iPhones. */
const HEIGHT = Platform.OS === 'ios' ? 56 : 66;
const WIDTH = HEIGHT * 0.54;
const LINE = 28;

/** The title of a tab next to the mark of the app, which sticks out over the lower edge of the header. */
export function HomeTitle({ children }: { children: string }) {
    const colours = useColours();
    const isDark = useLook().shown === 'dark';
    return (
        <View style={{ height: LINE, paddingLeft: WIDTH + 12, justifyContent: 'center' }}>
            <Image
                source={isDark ? darkMark : mark}
                accessible={false}
                resizeMode="contain"
                // From near the top of the header.
                style={{ position: 'absolute', left: 0, top: Platform.OS === 'ios' ? -4 : -9, width: WIDTH, height: HEIGHT }}
            />
            <Text accessibilityRole="header" numberOfLines={1} style={{ fontSize: 22, lineHeight: LINE, fontWeight: '600', color: colours.text }}>
                {children}
            </Text>
        </View>
    );
}
