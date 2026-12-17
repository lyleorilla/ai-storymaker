/**
 * Note: When using the Node.JS APIs, the config file
 * doesn't apply. Instead, pass options directly to the APIs.
 *
 * All configuration options: https://remotion.dev/docs/config
 */

import { Config } from "@remotion/cli/config";

Config.setRspack(true);
Config.setVideoImageFormat("jpeg");
Config.setOverwriteOutput(true);
Config.setDefaultPremountInSeconds(2);

// Remotion's bundled chrome-headless-shell (158) crashes on this machine
// (macOS 12 + OCLP: missing VideoToolbox symbol). Brave 150 works.
// Override with REMOTION_BROWSER_EXECUTABLE if needed.
Config.setBrowserExecutable(
  process.env.REMOTION_BROWSER_EXECUTABLE ??
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
);
