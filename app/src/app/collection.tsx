import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goBack, nameParam } from '../actions';
import { AddMenu } from '../AddMenu';
import { Button } from '../Button';
import { removeCollection, renameCollection, useCollection } from '../collections';
import { ask, attempt } from '../dialogs';
import { NameDialog } from '../NameDialog';
import { PieceList } from '../PieceList';

export default function Collection() {
    const { name } = useLocalSearchParams<{ name: string }>();
    const { pieces, isArranged } = useCollection(name);
    const { bottom, left, right } = useSafeAreaInsets();
    const [isNaming, setNaming] = useState(false);

    const rename = (wanted: string) => {
        setNaming(false);
        attempt('Could not rename the collection', () => router.setParams(nameParam(renameCollection(name, wanted))));
    };
    const remove = async () => {
        if (!(await ask('Delete this collection?', `“${name}” will be deleted. Its pieces stay in the library.`, 'Delete', { isDanger: true }))) return;
        if (attempt('Could not delete the collection', () => removeCollection(name))) goBack();
    };
    return (
        // Margins, because padding would not move the "+" button.
        <View style={{ flex: 1, marginBottom: bottom, marginLeft: left, marginRight: right }}>
            <Stack.Screen options={{ title: name }} />
            <PieceList
                pieces={pieces}
                isNumbered={isArranged}
                empty="This collection is empty. Tap + to choose pieces for it."
                footer={
                    <View style={styles.actions}>
                        {pieces.length > 1 && <Button label="Change the order" onPress={() => router.push({ pathname: '/arrange', params: nameParam(name) })} />}
                        <Button label="Rename" onPress={() => setNaming(true)} />
                        <Button kind="danger" label="Delete collection" onPress={() => void remove()} />
                    </View>
                }
            />
            <AddMenu label="Choose pieces" choices={[{ label: 'Choose pieces', onPress: () => router.push({ pathname: '/choose', params: nameParam(name) }) }]} />
            {isNaming && <NameDialog title="Rename the collection" name={name} action="Rename" onDone={rename} onCancel={() => setNaming(false)} />}
        </View>
    );
}

const styles = StyleSheet.create({
    actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, padding: 24 }
});
