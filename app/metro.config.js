const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// The example scores are bundled as plain files.
config.resolver.assetExts.push('mxl');
module.exports = config;
