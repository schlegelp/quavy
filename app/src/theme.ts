import type { TextStyle } from 'react-native';

export const colours = {
    paper: '#fffdf8',
    panel: '#f6f1e6',
    line: '#e2dac8',
    text: '#1c1c1e',
    quiet: '#6b6455',
    /** For signs that should not draw attention. */
    faint: '#a89f8c',
    accent: '#c2410c'
};

export const inputStyle: TextStyle = {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colours.line,
    backgroundColor: '#fff',
    fontSize: 16,
    color: colours.text
};
