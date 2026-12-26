import { describe, expect, it } from 'vitest';
import { libraries, texts } from '../assets/licences.json';
import scoreView from '../../score-view/package.json';
import app from '../package.json';
import { credits, paragraphs } from '../src/credits';

describe('credits', () => {
    it('have a licence text for each entry', () => {
        const names = libraries.map(l => l.name);
        expect(names).toContain('Quavy');
        for (const { licence } of credits.flatMap(c => c.items)) if (licence) expect(names).toContain(licence);
        for (const { name, text } of libraries) expect(texts[text]?.length, name).toBeGreaterThan(400);
    });
    it('name homr the way it asks for', () => {
        const all = credits.flatMap(c => c.items.map(i => i.text)).join('\n');
        expect(all).toContain('Uses homr (https://github.com/liebharc/homr), licensed under AGPL-3.0');
        expect(all).toContain('homr model weights by the homr contributors, https://github.com/liebharc/homr, licensed under CC BY-SA 4.0');
    });
    it('cover the libraries that the app asks for', () => {
        // These only help to build the app, or show up as part of "Expo for Android".
        const notInApp = ['@quavy/score-view', 'expo-build-properties', 'react-dom', 'react-native-web', 'expo-splash-screen'];
        const names = libraries.map(l => (l.name === 'alphaTab' ? '@coderline/alphatab' : l.name));
        for (const name of Object.keys({ ...app.dependencies, ...scoreView.dependencies })) {
            if (!notInApp.includes(name)) expect(names, 'Run "npm run licences -w app"').toContain(name);
        }
    });
    it('tell apart what is only in the Android version or the one for iPhones', () => {
        const only = Object.fromEntries(libraries.map(l => [l.name, l.only]));
        expect(only).toMatchObject({ Kotlin: 'android', SocketRocket: 'ios' });
        for (const name of ['Quavy', 'OpenCV', 'ONNX Runtime', 'Hermes', 'react-native']) expect(only[name], name).toBeUndefined();
    });
    it('join broken lines, but not lists and headings', () => {
        const text = 'MIT License\n\nCopyright (c) 2020 Somebody\n\nPermission is hereby granted, free of charge, to any person obtaining\na copy of this software.\n\n  1. Redistributions of source code must retain the above copyright notice,\n     this list of conditions.\n  2. Neither the name nor anything else.';
        expect(paragraphs(text)).toEqual([
            'MIT License',
            'Copyright (c) 2020 Somebody',
            'Permission is hereby granted, free of charge, to any person obtaining a copy of this software.',
            '1. Redistributions of source code must retain the above copyright notice, this list of conditions.',
            '2. Neither the name nor anything else.'
        ]);
    });
});
