/**
 * Makes the Android build pack the score view, and pack it again when it has
 * changed. React Native only watches the scripts inside the app's own folder.
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const gradle = `
def repository = file('../../..')
def buildScoreView = tasks.register('buildScoreView', Exec) {
    workingDir "$repository/score-view"
    commandLine 'node', 'build.mjs'
    inputs.dir "$repository/score-view/src"
    inputs.files "$repository/score-view/build.mjs", "$repository/package-lock.json"
    outputs.file "$repository/app/assets/score-view.html"
}
tasks.withType(com.facebook.react.tasks.BundleHermesCTask).configureEach {
    dependsOn buildScoreView
    inputs.files buildScoreView
    inputs.dir "$repository/score-view/src"
    inputs.dir "$repository/app/assets/examples"
}
`;

module.exports = config =>
    withAppBuildGradle(config, mod => {
        if (!mod.modResults.contents.includes('buildScoreView')) mod.modResults.contents += gradle;
        return mod;
    });
