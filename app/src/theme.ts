import type { TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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

/** The name of a piece or collection in a list. */
export const nameStyle: TextStyle = { fontSize: 17, fontWeight: '600', color: colours.text };

/** Smaller text below or beside it. */
export const quietStyle: TextStyle = { fontSize: 14, color: colours.quiet };

/** Shown instead of a list without entries. */
export const emptyStyle: TextStyle = { padding: 32, maxWidth: 420, alignSelf: 'center', fontSize: 15, lineHeight: 22, color: colours.quiet, textAlign: 'center' };

/** Space around a page that scrolls, clear of cameras and system bars. */
export function usePagePadding() {
    const { left, right, bottom } = useSafeAreaInsets();
    return { paddingLeft: 16 + left, paddingRight: 16 + right, paddingBottom: 24 + bottom };
}
