import { alphaTab } from '@coderline/alphatab-vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vitest/config';

// Phones only allow the better audio path and the screen wake lock over
// HTTPS, so we serve with a self-signed certificate. HTTP=1 turns that off.
const https = !process.env.HTTP && !process.env.VITEST;

export default defineConfig({
    plugins: [process.env.VITEST ? [] : alphaTab(), https ? basicSsl() : []],
    test: { environment: 'jsdom' }
});
