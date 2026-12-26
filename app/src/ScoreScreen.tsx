import { useKeepAwake } from 'expo-keep-awake';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goBack } from './actions';
import { Button } from './Button';
import { makeStyles } from './theme';

interface Props {
    background: string;
    /** Shown instead of the score, with a way back. Empty if all is well. */
    problem: string;
    children: ReactNode;
}

/** A screen without a title bar, filled by a score view. The phone stays awake. */
export function ScoreScreen({ background, problem, children }: Props) {
    const styles = useStyles();
    useKeepAwake();
    const { top, bottom, left, right } = useSafeAreaInsets();
    return (
        <View style={{ flex: 1, backgroundColor: background, paddingTop: top, paddingBottom: bottom, paddingLeft: left, paddingRight: right }}>
            {/* Lyrics are typed inside of the score view, which does not see the keyboard. */}
            <KeyboardAvoidingView behavior="padding" style={{ flex: problem ? 0 : 1 }}>
                {children}
            </KeyboardAvoidingView>
            {!!problem && (
                <View style={styles.problem}>
                    <Text style={styles.text}>{problem}</Text>
                    <Button label="Back" onPress={goBack} />
                </View>
            )}
        </View>
    );
}

const useStyles = makeStyles(colours => ({
    problem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32 },
    text: { fontSize: 16, color: colours.text, textAlign: 'center' }
}));
