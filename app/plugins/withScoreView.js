/**
 * Makes the Android and iPhone builds pack the score view, and pack it again when
 * it has changed. React Native only watches the scripts inside the app's own folder.
 */
const { withAppBuildGradle, withXcodeProject } = require('expo/config-plugins');

const gradle = `
def repository = file('../../..')
def buildScoreView = tasks.register('buildScoreView', Exec) {
    workingDir "$repository/score-view"
    commandLine 'node', 'build.mjs'
    inputs.dir "$repository/score-view/src"
    inputs.dir "$repository/score-view/sounds"
    inputs.files "$repository/score-view/build.mjs", "$repository/package-lock.json"
    outputs.file "$repository/app/assets/score-view.html"
}
tasks.withType(com.facebook.react.tasks.BundleHermesCTask).configureEach {
    inputs.files buildScoreView
    inputs.dir "$repository/score-view/src"
    inputs.dir "$repository/score-view/sounds"
    inputs.dir "$repository/app/assets/examples"
}
`;

const withAndroid = config =>
    withAppBuildGradle(config, mod => {
        if (!mod.modResults.contents.includes('buildScoreView')) mod.modResults.contents += gradle;
        return mod;
    });

/** While developing, the scripts come from the Mac, so there is nothing to pack. */
const shell = `if [[ "$CONFIGURATION" != *Debug* ]]; then
  "$NODE_BINARY" "$PROJECT_DIR/../../score-view/build.mjs" || exit 1
fi

`;
/** Comes in Expo's script after it has found Node, and before it packs the app. */
const place = '# The project root by default';

const withIos = config =>
    withXcodeProject(config, mod => {
        const steps = Object.values(mod.modResults.hash.project.objects.PBXShellScriptBuildPhase).filter(step => step.shellScript);
        if (steps.some(step => step.shellScript.includes('score-view/build.mjs'))) return mod;
        const step = steps.find(({ shellScript }) => shellScript.includes(place));
        if (!step) throw new Error('The Xcode project has changed. See plugins/withScoreView.js.');
        // Stored as one quoted line.
        step.shellScript = step.shellScript.replace(place, () => JSON.stringify(shell).slice(1, -1) + place);
        return mod;
    });

module.exports = config => withIos(withAndroid(config));
