import { defineConfig } from "tsdown";

export default defineConfig([
  {
    entry: { index: "src/index.ts", react: "src/react/index.ts" },
    platform: "browser",
    dts: true,
    copy: [{ from: "src/react/styles.css", to: "dist" }],
  },
  {
    entry: {
      server: "src/server/index.ts",
      "browser-stub": "src/server/browser-stub.ts",
      cli: "src/server/cli.ts",
    },
    platform: "node",
    fixedExtension: false,
    dts: true,
    clean: false,
  },
]);
