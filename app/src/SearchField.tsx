import { TextInput } from 'react-native';
import { useColours, useTexts } from './theme';
import { useOwnTouches } from './touches';

interface Props {
    value: string;
    onChange(value: string): void;
    placeholder: string;
}

export function SearchField({ value, onChange, placeholder }: Props) {
    const colours = useColours();
    const texts = useTexts();
    // A finger can move the text or select some of it.
    const ownTouches = useOwnTouches();
    return (
        <TextInput
            style={[texts.input, { margin: 12 }]}
            value={value}
            onChangeText={onChange}
            placeholder={placeholder}
            placeholderTextColor={colours.quiet}
            autoCorrect={false}
            {...ownTouches}
            clearButtonMode="while-editing"
        />
    );
}
