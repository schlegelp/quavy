import { TextInput } from 'react-native';
import { colours, inputStyle } from './theme';

interface Props {
    value: string;
    onChange(value: string): void;
    placeholder: string;
}

export function SearchField({ value, onChange, placeholder }: Props) {
    return (
        <TextInput
            style={[inputStyle, { margin: 12 }]}
            value={value}
            onChangeText={onChange}
            placeholder={placeholder}
            placeholderTextColor={colours.quiet}
            autoCorrect={false}
            clearButtonMode="while-editing"
        />
    );
}
