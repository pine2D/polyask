import type { Configuration } from "webpack";

import { createRules } from "./webpack.rules";

export const rendererConfig = (
  _env: unknown = {},
  args: Record<string, unknown> = {}
): Configuration => ({
  devtool: "source-map",
  module: { rules: createRules({ cssSourceMap: args.mode !== "production" }) },
  resolve: { extensions: [".js", ".ts", ".jsx", ".tsx", ".css", ".json"] }
});
