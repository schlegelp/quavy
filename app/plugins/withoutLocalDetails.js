/**
 * Keeps details of the computer that builds the Android app out of the app:
 * its address in the local network, and the folders of the source files, which
 * would stand in error messages. engine/CMakeLists.txt does the same for the engine.
 */
const { withAppBuildGradle, withGradleProperties } = require('expo/config-plugins');

/** React Native otherwise writes in the address where a development build looks for its scripts. Over USB, "localhost" works too. */
const address = { type: 'property', key: 'reactNativeDevServerIp', value: 'localhost' };

const start = '    defaultConfig {\n';
const flags = `        externalNativeBuild {
            cmake {
                cppFlags "-ffile-prefix-map=\${gradle.gradleUserHomeDir}/=", "-ffile-prefix-map=\${file('../../..')}/="
            }
        }
`;

const withAddress = config =>
    withGradleProperties(config, mod => {
        mod.modResults = [...mod.modResults.filter(item => item.key !== address.key), address];
        return mod;
    });

module.exports = config =>
    withAppBuildGradle(withAddress(config), mod => {
        const { contents } = mod.modResults;
        if (contents.includes('-ffile-prefix-map')) return mod;
        if (!contents.includes(start)) throw new Error('The Android project has changed. See plugins/withoutLocalDetails.js.');
        mod.modResults.contents = contents.replace(start, () => start + flags);
        return mod;
    });
