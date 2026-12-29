import { useEffect, useRef } from 'react';
import { TextInput } from 'react-native';
import { pauseSwipes } from './swipes';
import { useColours, useTexts } from './theme';

interface Props {
    value: string;
    onChange(value: string): void;
    placeholder: string;
}

export function SearchField({ value, onChange, placeholder }: Props) {
    const colours = useColours();
    const texts = useTexts();
    /** A finger that moves through the text must not change to another tab. */
    const release = useRef(() => {});
    const letGo = () => release.current();
    useEffect(() => letGo, []);
    return (
        <TextInput
            style={[texts.input, { margin: 12 }]}
            value={value}
            onChangeText={onChange}
            placeholder={placeholder}
            placeholderTextColor={colours.quiet}
            autoCorrect={false}
            onTouchStart={() => {
                letGo();
                release.current = pauseSwipes();
            }}
            onTouchEnd={letGo}
            onTouchCancel={letGo}
            clearButtonMode="while-editing"
        />
    );
}
