import { StyleSheet, Text, View } from 'react-native';
import type { Piece } from './library';
import { useReading } from './reader';
import { colours } from './theme';

/** How far the reading of a scanned piece is. */
export function ReadingStatus({ piece }: { piece: Piece }) {
    const reading = useReading();
    if (!piece.unread) return null;
    if (piece.unread.problem) return <Text style={styles.problem}>Could not read the music</Text>;
    if (reading?.id !== piece.id) return <Text style={styles.text}>Waiting to be read</Text>;
    const percent = Math.round(reading.share * 100);
    return (
        <View style={styles.reading}>
            <Text style={styles.text}>Reading the music… {percent}%</Text>
            <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: percent }}>
                <View style={[styles.bar, { width: `${percent}%` }]} />
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    reading: { gap: 6 },
    text: { fontSize: 14, color: colours.quiet },
    problem: { fontSize: 14, color: colours.accent },
    track: { height: 4, borderRadius: 2, backgroundColor: colours.line, overflow: 'hidden' },
    bar: { height: 4, backgroundColor: colours.accent }
});
