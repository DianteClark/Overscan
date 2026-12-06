/* eslint-disable @typescript-eslint/no-var-requires */
/**
 * Bundles the Overscan web player (runtime + boot script) into
 * appData/overscan-player/player.js. Exported web games copy this file.
 *
 *   yarn build:overscan-player [--watch]
 */
const path = require("path");
const esbuild = require("esbuild");

const root = path.resolve(__dirname, "../..");
const watch = process.argv.includes("--watch");

const options = {
  entryPoints: [path.join(root, "src/apps/overscan-player/main.ts")],
  outfile: path.join(root, "appData/overscan-player/player.js"),
  bundle: true,
  minify: !watch,
  sourcemap: watch ? "inline" : false,
  format: "iife",
  target: "es2020",
  tsconfig: path.join(root, "tsconfig.json"),
  alias: { path: "path-browserify" },
  define: {
    __dirname: JSON.stringify("/"),
    "process.env.NODE_ENV": JSON.stringify(
      watch ? "development" : "production",
    ),
  },
  logLevel: "info",
};

const buildOverscanPlayer = async () => {
  if (watch) {
    const ctx = await esbuild.context(options);
    await ctx.watch();
  } else {
    await esbuild.build(options);
  }
};

module.exports = { buildOverscanPlayer };

if (require.main === module) {
  buildOverscanPlayer().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
