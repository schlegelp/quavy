import { TextDialog, type TextDialogProps } from './TextDialog';

interface Props extends Pick<TextDialogProps, 'title' | 'action' | 'onDone' | 'onCancel'> {
    /** The name to start from. */
    name?: string;
}

/** Asks for the name of a collection. */
export function NameDialog({ name, ...others }: Props) {
    return <TextDialog {...others} start={name} label="Name" placeholder="For example: Lessons" maxLength={60} />;
}
