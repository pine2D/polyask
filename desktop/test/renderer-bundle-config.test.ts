import assert from "node:assert/strict";
import test from "node:test";

import type { Configuration } from "webpack";

import { rendererConfig } from "../webpack.renderer.config";
import { readSource } from "./fixtures";

function cssLoaderOptions(rules: NonNullable<Configuration["module"]>["rules"]): Record<string, unknown> | null {
  for (const rule of rules ?? []) {
    if (!rule || rule === "..." || !Array.isArray(rule.use)) continue;
    for (const entry of rule.use) {
      if (typeof entry === "object" && entry !== null && entry.loader === "css-loader") {
        return (entry.options as Record<string, unknown> | undefined) ?? null;
      }
    }
  }
  return null;
}

test("production renderer webpack disables inline CSS source maps while preserving external JS source maps", () => {
  const prod = rendererConfig({}, { mode: "production" });
  const dev = rendererConfig({}, { mode: "development" });
  assert.equal(prod.devtool, "source-map");
  assert.equal(cssLoaderOptions(prod.module?.rules)?.sourceMap, false);
  assert.equal(cssLoaderOptions(dev.module?.rules)?.sourceMap, true);
});

test("mermaid renderer delegates dynamic import to the Webpack-owned JS bridge", () => {
  const rendererSource = readSource("src/renderer/mermaid-renderer.ts");
  const bridgeSource = readSource("src/renderer/mermaid-loader.js");
  assert.doesNotMatch(rendererSource, /import\s*\(\s*['"]mermaid['"]\s*\)/);
  assert.match(rendererSource, /from\s+['"]\.\/mermaid-loader['"]/);
  assert.match(bridgeSource, /import\s*\(\s*['"]mermaid['"]\s*\)/);
});
