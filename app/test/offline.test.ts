import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { isOwnPage, OFFLINE_POLICY } from '../src/offline';

it('has the same rule in the score view', () => expect(readFileSync('../score-view/src/index.html', 'utf8')).toContain(OFFLINE_POLICY));
it.each([
    ['https://localhost/', true],
    ['about:blank', true],
    ['https://localhost.example.org/', false],
    ['https://example.org/?https://localhost/', false],
    ['http://localhost/', false],
    ['intent://example.org', false]
])('decides whether a page may go to %s', (url, expected) => expect(isOwnPage({ url })).toBe(expected));
