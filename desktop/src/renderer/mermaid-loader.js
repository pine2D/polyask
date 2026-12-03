// Keep dynamic import() in this Webpack-owned module: the TypeScript project remains CommonJS.
export async function loadMermaid() {
  const { default: mermaid } = await import('mermaid');
  return mermaid;
}
