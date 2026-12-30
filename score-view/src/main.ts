/** Starts the player or the correction screen, whichever the app asks for. */
import type { ToView } from './messages';
import { $, send } from './page';

async function receive(message: ToView) {
    try {
        if (message?.type === 'open') {
            document.body.className = 'player';
            (await import('./player')).openScore(message);
        } else if (message?.type === 'arrange') {
            document.body.className = 'player preview';
            (await import('./player')).openArrangement(message);
        } else if (message?.type === 'ease') {
            document.body.className = 'player preview';
            (await import('./player')).openEased(message);
        } else if (message?.type === 'print') {
            const { layOut } = await import('./print');
            await layOut(message).then(
                html => send({ type: 'printable', html }),
                error => send({ type: 'failed', problem: error instanceof Error ? error.message : String(error) })
            );
        } else if (message?.type === 'thumbnail') {
            const { drawThumbnail } = await import('./thumbnail');
            await (await import('./player')).whenQuiet();
            send({ type: 'thumbnail', id: message.id, picture: await drawThumbnail(message.xml, message.instrument).catch(() => null) });
        } else if (message?.type === 'favourite') (await import('./player')).showFavourite(message.favourite);
        else if (message?.type === 'look') {
            if (document.body.classList.contains('player')) (await import('./player')).changeLook(message.look);
            else (await import('./editor')).changeLook(message.look);
        } else if (message?.type === 'correct') {
            document.body.className = 'correcting';
            (await import('./editor')).openEditor(message);
        } else if (message?.type === 'photo') (await import('./editor')).showPhoto(message.page, message.data);
    } catch (error) {
        $('message').textContent = `Something went wrong: ${error instanceof Error ? error.message : error}`;
    }
}
// The app calls receive() directly; a surrounding web page posts a message.
Object.assign(window, { receive });
window.addEventListener('message', e => {
    if (e.source === window.parent && window.parent !== window) void receive(e.data);
});
send({ type: 'ready' });
