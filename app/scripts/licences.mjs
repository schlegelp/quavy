// Collects the licences of everything inside the Android app for the credits
// screen. See licences/README.md.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const root = join(app, '..');
const read = path => readFileSync(path, 'utf8').replace(/\r\n?/g, '\n').trim();
const text = name => read(join(app, 'licences', `${name}.txt`));
const modules = join(root, 'node_modules');
const opencv = join(root, 'engine/build/src/opencv-5.1.0');
const onnx = join(root, 'engine/build/src/onnxruntime-osx-arm64-1.28.0');
const alphaTab = join(modules, '@coderline/alphatab');

const apache = read(join(opencv, 'LICENSE'));
const reactNative = read(join(modules, 'react-native/LICENSE'));
const expo = read(join(modules, 'expo/LICENSE'));

/** Name, short name of the licence, text. */
const found = [
    ['Clefcatch', 'AGPL-3.0', read(join(root, 'LICENSE'))],
    ['homr', 'AGPL-3.0', read(join(root, 'LICENSE'))],
    ['homr model weights', 'CC BY-SA 4.0', text('cc-by-sa-4.0')],
    ['PaddleOCR models and RapidOCR', 'Apache-2.0', text('rapidocr')],
    ['alphaTab', 'MPL-2.0', read(join(alphaTab, 'LICENSE'))],
    ['TinySoundFont and SFZero', 'MIT', text('tinysoundfont')],
    ['Bravura', 'OFL-1.1', read(join(alphaTab, 'dist/font/Bravura-OFL.txt'))],
    ['Sonivox', 'Apache-2.0', `${read(join(alphaTab, 'dist/soundfont/LICENSE'))}\n\n${apache}`],
    ['OpenCV', 'Apache-2.0', `${read(join(opencv, 'COPYRIGHT'))}\n\n${apache}`],
    ['Carotene', 'BSD-3-Clause', text('carotene')],
    ['KleidiCV', 'Apache-2.0', apache],
    ['cpufeatures', 'Apache-2.0', read(join(opencv, '3rdparty/cpufeatures/LICENSE'))],
    ['HarfBuzz', 'MIT', read(join(opencv, '3rdparty/harfbuzz/COPYING'))],
    ['libjpeg-turbo', 'IJG, BSD-3-Clause', `${read(join(opencv, '3rdparty/libjpeg-turbo/LICENSE.md'))}\n\n${read(join(opencv, '3rdparty/libjpeg-turbo/README.ijg'))}`],
    ['libpng', 'libpng-2.0', read(join(opencv, '3rdparty/libpng/LICENSE'))],
    ['zlib', 'Zlib', read(join(opencv, '3rdparty/zlib/LICENSE'))],
    ['ONNX Runtime', 'MIT', read(join(onnx, 'LICENSE'))],
    ['Libraries inside ONNX Runtime', 'various', read(join(onnx, 'ThirdPartyNotices.txt'))],
    // Compiled into React Native and the libraries it uses.
    ['LLVM libc++', 'Apache-2.0 with LLVM exception', text('libcxx')],
    ['Boost', 'BSL-1.0', text('boost')],
    ['double-conversion', 'BSD-3-Clause', text('double-conversion')],
    ['fast_float', 'MIT', text('fast_float')],
    ['fmt', 'MIT', text('fmt')],
    ['Folly', 'Apache-2.0', apache],
    ['glog', 'BSD-3-Clause', text('glog')],
    ['giflib', 'MIT', text('giflib')],
    ['libwebp', 'BSD-3-Clause', text('libwebp')],
    ['Zstandard', 'BSD-3-Clause', text('zstd')]
];

// ------------------------------------------------ JavaScript, from the list of files in the bundle

const map = JSON.parse(readFileSync(join(app, 'android/app/build/generated/sourcemaps/react/release/index.android.bundle.map')));
const folders = new Set();
for (const file of map.sources ?? map.sections.flatMap(section => section.map.sources)) {
    const match = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file);
    if (match) folders.add(match[1].slice(match[1].indexOf('node_modules/')));
}
/** Packages without a licence file. */
const missing = { 'expo-router': expo, 'standard-navigation': text('standard-navigation') };
for (const folder of folders) {
    const path = join(root, folder);
    const { name, license } = JSON.parse(readFileSync(join(path, 'package.json')));
    const file = readdirSync(path).find(f => /^licen[cs]e(\.\w+)?$/i.test(f));
    const content = file ? read(join(path, file)) : (missing[name] ?? (name.startsWith('@react-native/') ? reactNative : null));
    if (!content || typeof license !== 'string') throw new Error(`No licence for the package ${name}`);
    found.push([name, license, content]);
}
found.push(['react-helmet-async', 'Apache-2.0', read(join(modules, 'expo-router/vendor/react-helmet-async/LICENSE'))]);

// ------------------------------------------------ Android libraries, from Gradle

const others = {
    'com.facebook.fresco': ['Fresco', 'MIT', text('fresco')],
    'com.facebook.hermes': ['Hermes', 'MIT', text('hermes')],
    'com.facebook.infer.annotation': ['Infer annotations', 'MIT', text('infer')],
    'com.facebook.react': ['React Native for Android', 'MIT', reactNative],
    'com.facebook.yoga': ['Yoga', 'MIT', reactNative],
    'com.github.bumptech.glide': ['Glide', 'BSD-2-Clause, Apache-2.0, MIT', text('glide')],
    'com.parse.bolts': ['Bolts', 'BSD-3-Clause', text('bolts')],
    'org.brotli': ['Brotli', 'MIT', text('brotli')]
};
const isExpo = group => /^(expo\.|host\.exp|io\.github\.expo)/.test(group);
/** Names for groups under the Apache licence. A new group has to be added here, after a look at its licence. */
const underApache = {
    androidx: 'Android Jetpack (androidx)',
    'com.facebook.fbjni': 'fbjni',
    'com.facebook.soloader': 'SoLoader',
    'com.google.android.material': 'Material Components for Android',
    'com.google.code.findbugs': 'JSR 305 annotations',
    'com.google.code.gson': 'Gson',
    'com.google.errorprone': 'Error Prone annotations',
    'com.google.guava': 'Guava',
    'com.squareup.okhttp3': 'OkHttp',
    'com.squareup.okio': 'Okio',
    'com.squareup.zstd': 'zstd-kmp',
    'com.vanniktech': 'Android Image Cropper',
    'commons-codec': 'Apache Commons Codec',
    'commons-io': 'Apache Commons IO',
    'javax.inject': 'javax.inject',
    'org.jetbrains': 'JetBrains annotations',
    'org.jetbrains.kotlin': 'Kotlin',
    'org.jetbrains.kotlinx': 'Kotlin coroutines',
    'org.jspecify': 'JSpecify'
};
const android = join(app, 'android');
const tree = execFileSync(join(android, 'gradlew'), ['-q', ':app:dependencies', '--configuration', 'releaseRuntimeClasspath', '--console=plain'], {
    cwd: android,
    encoding: 'utf8',
    maxBuffer: 1e8
});
const groups = new Set([...tree.matchAll(/(?:---|->) ([\w.-]+):[\w.-]+/g)].map(match => match[1].replace(/^androidx\..*/, 'androidx')));
for (const group of groups) {
    if (isExpo(group)) found.push(['Expo for Android', 'MIT', expo]);
    else if (others[group]) found.push(others[group]);
    else if (underApache[group]) found.push([underApache[group], 'Apache-2.0', apache]);
    else throw new Error(`Unknown licence of the Android library ${group}`);
}

// ------------------------------------------------ Many share a text, so each is stored once

const texts = [...new Set(found.map(([, , content]) => content))];
const libraries = [...new Map(found.map(([name, licence, content]) => [name, { name, licence, text: texts.indexOf(content) }])).values()].sort((a, b) =>
    a.name.replace('@', '').localeCompare(b.name.replace('@', ''), 'en', { sensitivity: 'base' })
);
const target = join(app, 'assets/licences.json');
const before = existsSync(target) ? JSON.parse(readFileSync(target)).libraries.map(l => l.name) : [];
writeFileSync(target, JSON.stringify({ libraries, texts }, null, 1) + '\n');
const names = libraries.map(l => l.name);
console.log(`${names.length} libraries, ${texts.length} texts`);
console.log('New:', names.filter(n => !before.includes(n)).join(', ') || 'none');
console.log('Gone:', before.filter(n => !names.includes(n)).join(', ') || 'none');
