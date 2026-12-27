// Collects the licences of everything inside the app, on Android and on iPhones,
// for the credits screen. See licences/README.md.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
const sounds = join(root, 'score-view/sounds/licences');

const apache = read(join(opencv, 'LICENSE'));
const reactNative = read(join(modules, 'react-native/LICENSE'));
const expo = read(join(modules, 'expo/LICENSE'));

/** Name, short name of the licence, text, and "android" or "ios" if it is only in one version. */
const found = [
    ['Quavy', 'AGPL-3.0', read(join(root, 'LICENSE'))],
    ['homr', 'AGPL-3.0', read(join(root, 'LICENSE'))],
    ['homr model weights', 'CC BY-SA 4.0', text('cc-by-sa-4.0')],
    ['PaddleOCR models and RapidOCR', 'Apache-2.0', text('rapidocr')],
    ['alphaTab', 'MPL-2.0', read(join(alphaTab, 'LICENSE'))],
    ['TinySoundFont and SFZero', 'MIT', text('tinysoundfont')],
    ['Bravura', 'OFL-1.1', read(join(alphaTab, 'dist/font/Bravura-OFL.txt'))],
    ['YDP Grand Piano', 'CC BY 3.0', read(join(sounds, 'piano.txt'))],
    ['Spanish classical guitar and Ukulele', 'CC0-1.0', read(join(sounds, 'nylon-and-ukulele.txt'))],
    ['FSS Steel-String Acoustic Guitar', 'GPL-3.0', read(join(sounds, 'steel.txt'))],
    ['Sonivox', 'Apache-2.0', `${read(join(alphaTab, 'dist/soundfont/LICENSE'))}\n\n${apache}`],
    ['OpenCV', 'Apache-2.0', `${read(join(opencv, 'COPYRIGHT'))}\n\n${apache}`],
    ['Carotene', 'BSD-3-Clause', text('carotene'), 'android'],
    ['KleidiCV', 'Apache-2.0', apache],
    ['cpufeatures', 'Apache-2.0', read(join(opencv, '3rdparty/cpufeatures/LICENSE')), 'android'],
    ['HarfBuzz', 'MIT', read(join(opencv, '3rdparty/harfbuzz/COPYING'))],
    ['libjpeg-turbo', 'IJG, BSD-3-Clause', `${read(join(opencv, '3rdparty/libjpeg-turbo/LICENSE.md'))}\n\n${read(join(opencv, '3rdparty/libjpeg-turbo/README.ijg'))}`],
    ['libpng', 'libpng-2.0', read(join(opencv, '3rdparty/libpng/LICENSE'))],
    ['zlib', 'Zlib', read(join(opencv, '3rdparty/zlib/LICENSE'))],
    ['ONNX Runtime', 'MIT', read(join(onnx, 'LICENSE'))],
    ['Libraries inside ONNX Runtime', 'various', read(join(onnx, 'ThirdPartyNotices.txt'))],
    // Compiled into React Native and the libraries it uses.
    ['LLVM libc++', 'Apache-2.0 with LLVM exception', text('libcxx'), 'android'],
    ['Boost', 'BSL-1.0', text('boost')],
    ['double-conversion', 'BSD-3-Clause', text('double-conversion')],
    ['fast_float', 'MIT', text('fast_float')],
    ['fmt', 'MIT', text('fmt')],
    ['Folly', 'Apache-2.0', apache],
    ['glog', 'BSD-3-Clause', text('glog')],
    ['giflib', 'MIT', text('giflib'), 'android'],
    ['libwebp', 'BSD-3-Clause', text('libwebp'), 'android'],
    ['Zstandard', 'BSD-3-Clause', text('zstd'), 'android']
];

// ------------------------------------------------ JavaScript, from the list of files in the bundle

/** Folders of the packages, from the "source map" that comes with a bundle. */
function packagesIn(path) {
    const map = JSON.parse(readFileSync(path));
    const matches = (map.sources ?? map.sections.flatMap(section => section.map.sources)).map(file => /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file));
    return new Set(matches.filter(Boolean).map(([, folder]) => folder.slice(folder.indexOf('node_modules/'))));
}

/** Xcode keeps no such list, so pack the scripts once more. */
function packForIphones() {
    const folder = mkdtempSync(join(tmpdir(), 'licences-'));
    const map = join(folder, 'main.map');
    try {
        const options = ['--platform', 'ios', '--dev', 'false', '--entry-file', join(modules, 'expo-router/entry.js'), '--bundle-output', join(folder, 'main.jsbundle'), '--sourcemap-output', map];
        execFileSync('npx', ['expo', 'export:embed', ...options], { cwd: app, env: { ...process.env, NODE_ENV: 'production', EXPO_NO_TELEMETRY: '1' }, stdio: ['ignore', 'ignore', 'inherit'] });
        return packagesIn(map);
    } finally {
        rmSync(folder, { recursive: true });
    }
}

const onAndroid = packagesIn(join(app, 'android/app/build/generated/sourcemaps/react/release/index.android.bundle.map'));
const onIphones = packForIphones();
/** Packages without a licence file. */
const missing = { 'expo-router': expo, 'standard-navigation': text('standard-navigation') };
for (const folder of new Set([...onAndroid, ...onIphones])) {
    const path = join(root, folder);
    const { name, license } = JSON.parse(readFileSync(join(path, 'package.json')));
    const file = readdirSync(path).find(f => /^licen[cs]e(\.\w+)?$/i.test(f));
    const content = file ? read(join(path, file)) : (missing[name] ?? (name.startsWith('@react-native/') ? reactNative : null));
    if (!content || typeof license !== 'string') throw new Error(`No licence for the package ${name}`);
    found.push([name, license, content, !onIphones.has(folder) ? 'android' : !onAndroid.has(folder) ? 'ios' : undefined]);
}
found.push(['react-helmet-async', 'Apache-2.0', read(join(modules, 'expo-router/vendor/react-helmet-async/LICENSE'))]);

// ------------------------------------------------ Android libraries, from Gradle

const hermes = ['Hermes', 'MIT', text('hermes')];
const yoga = ['Yoga', 'MIT', reactNative];
const others = {
    'com.facebook.fresco': ['Fresco', 'MIT', text('fresco')],
    'com.facebook.hermes': hermes,
    'com.facebook.infer.annotation': ['Infer annotations', 'MIT', text('infer')],
    'com.facebook.react': ['React Native for Android', 'MIT', reactNative],
    'com.facebook.yoga': yoga,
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
    if (isExpo(group)) found.push(['Expo for Android', 'MIT', expo, 'android']);
    else if (others[group]) found.push([...others[group], 'android']);
    else if (underApache[group]) found.push([underApache[group], 'Apache-2.0', apache, 'android']);
    else throw new Error(`Unknown licence of the Android library ${group}`);
}

// ------------------------------------------------ iPhone libraries, from CocoaPods

/** Listed already: in the engine, among the parts of React Native, or as a JavaScript package. */
const listed = ['QuavyEngine', 'RCT-Folly', 'boost', 'DoubleConversion', 'fast_float', 'fmt', 'glog', 'RNScreens', 'react-native-safe-area-context', 'react-native-webview'];
const pods = read(join(app, 'ios/Podfile.lock')).split('\nDEPENDENCIES:')[0];
for (const pod of new Set([...pods.matchAll(/^  - "?([\w-]+)/gm)].map(match => match[1]))) {
    if (listed.includes(pod)) continue;
    if (/^(Expo|EX)/.test(pod)) found.push(['Expo for iOS', 'MIT', expo, 'ios']);
    else if (pod === 'hermes-engine') found.push([...hermes, 'ios']);
    else if (pod === 'Yoga') found.push([...yoga, 'ios']);
    else if (pod === 'SocketRocket') found.push(['SocketRocket', 'BSD-3-Clause', text('socketrocket'), 'ios']);
    else if (/^(React|RCT|FBLazyVector$)/.test(pod)) found.push(['React Native for iOS', 'MIT', reactNative, 'ios']);
    else throw new Error(`Unknown licence of the iPhone library ${pod}`);
}

// ------------------------------------------------ Many share a text, so each is stored once

const texts = [...new Set(found.map(([, , content]) => content))];
const byName = new Map();
for (const [name, licence, content, only] of found) {
    const other = byName.get(name);
    byName.set(name, { name, licence, text: texts.indexOf(content), only: other && other.only !== only ? undefined : only });
}
const libraries = [...byName.values()].sort((a, b) =>
    a.name.replace('@', '').localeCompare(b.name.replace('@', ''), 'en', { sensitivity: 'base' })
);
const target = join(app, 'assets/licences.json');
const before = existsSync(target) ? JSON.parse(readFileSync(target)).libraries.map(l => l.name) : [];
writeFileSync(target, JSON.stringify({ libraries, texts }, null, 1) + '\n');
const names = libraries.map(l => l.name);
console.log(`${names.length} libraries, ${texts.length} texts`);
for (const phone of ['android', 'ios']) console.log(`Only on ${phone}:`, libraries.filter(l => l.only === phone).map(l => l.name).join(', '));
console.log('New:', names.filter(n => !before.includes(n)).join(', ') || 'none');
console.log('Gone:', before.filter(n => !names.includes(n)).join(', ') || 'none');
