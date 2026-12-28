/**
 * Signs the Android app with our own key if the variable QUAVY_SIGNING names a
 * file with "storeFile", "storePassword" and "keyAlias". Without the variable,
 * the app is signed with React Native's public test key, so that everyone can
 * build it. Neither the key nor its password belong in this repository.
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const config = `    signingConfigs {
        def signingFile = System.getenv('QUAVY_SIGNING')
        if (signingFile) {
            def signing = new Properties()
            file(signingFile).withInputStream { signing.load(it) }
            own {
                storeFile new File(file(signingFile).parentFile, signing.storeFile)
                storePassword signing.storePassword
                keyAlias signing.keyAlias
                keyPassword signing.storePassword
            }
        }
`;
const start = '    signingConfigs {\n';
/** Only the first one after "release {" in the build types. */
const release = /(buildTypes \{[\s\S]*?\n {8}release \{[\s\S]*?signingConfig )signingConfigs\.debug/;

module.exports = app =>
    withAppBuildGradle(app, mod => {
        const { contents } = mod.modResults;
        if (contents.includes('QUAVY_SIGNING')) return mod;
        if (!contents.includes(start) || !release.test(contents)) throw new Error('The Android project has changed. See plugins/withSigning.js.');
        mod.modResults.contents = contents.replace(start, () => config).replace(release, (_, before) => `${before}signingConfigs.findByName('own') ?: signingConfigs.debug`);
        return mod;
    });
