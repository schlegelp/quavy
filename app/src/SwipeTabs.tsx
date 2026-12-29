import { type ReactNode, useRef, useState } from 'react';
import { I18nManager, PanResponder, View, type ViewStyle } from 'react-native';
import { canSwipe, isSideways, tabAfter } from './swipes';

interface Props {
    tabs: readonly string[];
    current: string;
    onChange(tab: string): void;
    style?: ViewStyle;
    children: ReactNode;
}

/** The content of a tab. A swipe to the side leads to the next one. */
export function SwipeTabs({ style, children, ...props }: Props) {
    const now = useRef(props).current;
    Object.assign(now, props);
    const [responder] = useState(() => {
        /** One swipe, one tab. */
        let isDone = false;
        return PanResponder.create({
            onMoveShouldSetPanResponder: (_, movement) => canSwipe() && isSideways(movement),
            onPanResponderGrant: () => void (isDone = false),
            onPanResponderMove: (_, { dx }) => {
                const tab = isDone ? null : tabAfter(now.tabs, now.current, dx, I18nManager.isRTL);
                if (!tab) return;
                isDone = true;
                now.onChange(tab);
            }
        });
    });
    return (
        <View style={style} {...responder.panHandlers}>
            {children}
        </View>
    );
}
