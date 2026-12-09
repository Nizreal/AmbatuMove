const { withAndroidManifest } = require("expo/config-plugins");
module.exports = (config) =>
  withAndroidManifest(config, (result) => {
    const manifest = result.modResults.manifest;
    manifest.queries ??= [{}];
    const queries = manifest.queries[0];
    queries.package ??= [];
    if (
      !queries.package.some(
        (entry) => entry.$["android:name"] === "id.ambatufit.app",
      )
    ) {
      queries.package.push({ $: { "android:name": "id.ambatufit.app" } });
    }
    return result;
  });
