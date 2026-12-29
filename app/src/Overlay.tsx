import { useEffect } from 'react';
import { Modal, type ModalProps } from 'react-native';
import { pauseSwipes } from './swipes';

/** For dialogs and menus above the whole screen. Show it only while it is open. */
export function Overlay(props: Omit<ModalProps, 'visible'>) {
    // Touches in here also reach the screen behind it, which must not change to another tab.
    useEffect(pauseSwipes, []);
    return <Modal transparent animationType="fade" supportedOrientations={['portrait', 'landscape']} {...props} />;
}
