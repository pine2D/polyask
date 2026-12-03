import type { RuleSetRule } from "webpack";

export function createRules(options?: { readonly cssSourceMap?: boolean }): RuleSetRule[] {
  return [
    {
      test: /\.tsx?$/,
      exclude: /node_modules/,
      use: [{ loader: "ts-loader", options: { transpileOnly: true } }]
    },
    {
      test: /\.css$/,
      use: [
        "style-loader",
        {
          loader: "css-loader",
          options: { sourceMap: options?.cssSourceMap ?? true }
        }
      ]
    }
  ];
}

export const rules: RuleSetRule[] = createRules();
