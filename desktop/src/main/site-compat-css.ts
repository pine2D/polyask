import type { WebContents } from "electron";

import type { SiteDefinition } from "../shared/contracts";
import { navigationDisposition } from "./navigation";

// PolyAsk 主窗为无边框窗口（frame: false），仅外壳 .window-titlebar 拥有系统拖拽区。
// Electron 的 NativeWindow::NonClientHitTest 会无视层叠遮挡遍历所有 visible 的子 WebContentsView；
// 远程站点若自带桌面端/PWA 的 app-region: drag（如 chatgpt.com 顶栏、claude.ai titlebar），
// 既会在本站制造 HTCAPTION 死区（Windows 移入触发 WM_MOUSELEAVE -> ChatGPT 悬停侧栏误关），
// 也会从后台同矩形视图透传 HTCAPTION，吞掉前景站点顶栏点击（如 Kimi 侧栏收起键）。
// 用 user origin + initial !important：压过站点 author !important 与内联样式，同时保持计算值为 none，
// 避免 no-drag !important 导致 Blink 对全树每个 DOM 节点发送大量 no-drag 矩形。
export const SITE_NO_DRAG_CSS =
  "*, *::before, *::after { -webkit-app-region: initial !important; app-region: initial !important; window-drag: initial !important; }";

// ChatGPT 收起侧栏悬停展开时，[data-slate-sidebar-content] 的 my-1 ms-1 造成 4px 顶/左死区，
// 仅清顶与逻辑起边外边距，保留收起/展开/窄视口抽屉原有行为；不改 DOM、不碰 CSP。
export const CHATGPT_SIDEBAR_COMPAT_CSS =
  '[data-app-shell-sidebar-open="false"] [data-slate-sidebar-content="true"]:not([inert]):not([data-sidebar-collapsed]) {' +
  " margin-top: 0 !important; margin-inline-start: 0 !important; }";

export function compatCssForSiteUrl(site: SiteDefinition, url: string): string {
  if (site.key === "chatgpt" && navigationDisposition(site, url) === "site") {
    return `${SITE_NO_DRAG_CSS}\n${CHATGPT_SIDEBAR_COMPAT_CSS}`;
  }
  return SITE_NO_DRAG_CSS;
}

/** 所有站点视图每提交一份主文档即以 user origin 注入兼容 CSS（dom-ready 优先，did-finish-load 幂等兜底）。 */
export function attachSiteCompatCss(site: SiteDefinition, contents: WebContents): void {
  let docGeneration = 0;
  let injectedGeneration = -1;

  const ensureInjected = () => {
    if (contents.isDestroyed()) return;
    if (injectedGeneration === docGeneration) return;
    const generation = docGeneration;
    injectedGeneration = generation;
    const css = compatCssForSiteUrl(site, contents.getURL());
    void contents.insertCSS(css, { cssOrigin: "user" }).then((key) => {
      if (contents.isDestroyed()) return;
      if (generation !== docGeneration) {
        void contents.removeInsertedCSS(key).catch(() => {});
      }
    }, () => {
      if (injectedGeneration === generation) injectedGeneration = -1;
    });
  };

  contents.on("did-navigate", () => {
    docGeneration += 1;
    injectedGeneration = -1;
  });
  contents.on("dom-ready", ensureInjected);
  contents.on("did-finish-load", ensureInjected);
}
