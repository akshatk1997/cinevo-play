const fs = require('fs');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const realRoot = fs.realpathSync(__dirname);

if (realRoot !== __dirname) {
  config.watchFolders = [realRoot];
}

module.exports = config;
