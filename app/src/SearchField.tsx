import { TextInput } from 'react-native';
import { useColours, useTexts } from './theme';

interface Props {
    value: string;
    onChange(value: string): void;
    placeholder: string;
}

export function SearchField({ value, onChange, placeholder }: Props) {
    const colours = useColours();
    const texts = useTexts();
    return (
        <TextInput
            style={[texts.input, { margin: 12 }]}
            value={value}
            onChangeText={onChange}
            placeholder={placeholder}
            placeholderTextColor={colours.quiet}
            autoCorrect={false}
            clearButtonMode="while-editing"
        />
    );
}
