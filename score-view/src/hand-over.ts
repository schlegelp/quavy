/**
 * The score is drawn in another thread, which only gets alphaTab's own data.
 * What our drawing needs besides that goes along in a text of the score that
 * alphaTab doesn't show.
 */
import type * as alphaTab from '@coderline/alphatab';
import type { ClefChange } from './clefs';

const MARK = 'quavy:';

export const handOver = (score: alphaTab.model.Score, changes: ClefChange[]) => void (score.notices = MARK + JSON.stringify(changes));

export const handedOver = ({ notices }: alphaTab.model.Score): ClefChange[] => (notices.startsWith(MARK) ? JSON.parse(notices.slice(MARK.length)) : []);
