/** Keeps the web pages inside the app, which draw the score and the photos, away from the internet. */

/** For the head of a page: nothing may be loaded or sent. The score view has the same line in its index.html. */
export const OFFLINE_POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'unsafe-inline' data: blob:">`;

/** For onShouldStartLoadWithRequest: the page may not go to another address either. */
export const isOwnPage = ({ url }: { url: string }) => /^(https:\/\/localhost\/|about:|data:)/.test(url);
