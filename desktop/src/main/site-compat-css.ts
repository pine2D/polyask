import type { WebContents } from "electron";

import type { SiteDefinition } from "../shared/contracts";
import { navigationDisposition } from "./navigation";

// ChatGPT 收起侧栏悬停展开时，[data-slate-sidebar-content] 的 my-1 ms-1 造成 4px 顶/左死区，
// 光标移向右上角固定按钮时划过死区会立刻折叠。仅清已证实造成死区的顶与逻辑起边外边距，
// 保留收起/展开/窄视口抽屉原有行为；不改 DOM、不碰 CSP。
export const CHATGPT_SIDEBAR_COMPAT_CSS =
  '[data-app-shell-sidebar-open="false"] [data-slate-sidebar-content="true"]:not([inert]):not([data-sidebar-collapsed]) {' +
  " margin-top: 0 !important; margin-inline-start: 0 !important; }";

/** 仅在 chatgpt.com 主框架文档加载完成后按文档代次注入一次；不在 did-start 删除，防被拦外链清空旧文档补丁。 */
export function attachSiteCompatCss(site: SiteDefinition, contents: WebContents): void {
  if (site.key !== "chatgpt") return;
  let docGeneration = 0;
  let injectedGeneration = -1;
  let insertedKey: string | null = null;

  contents.on("did-navigate", () => {
    docGeneration += 1;
    insertedKey = null;
  });

  contents.on("did-finish-load", () => {
    if (contents.isDestroyed()) return;
    if (navigationDisposition(site, contents.getURL()) !== "site") return;
    if (injectedGeneration === docGeneration && insertedKey) return;
    const generation = docGeneration;
    injectedGeneration = generation;
    void contents.insertCSS(CHATGPT_SIDEBAR_COMPAT_CSS).then((key) => {
      if (contents.isDestroyed()) return;
      if (generation !== docGeneration) {
        void contents.removeInsertedCSS(key).catch(() => {});
        return;
      }
      insertedKey = key;
    }, () => {
      if (injectedGeneration === generation) injectedGeneration = -1;
    });
  });
}
