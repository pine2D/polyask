import { WebContentsView, type Session, type WebContents } from "electron";

import type { SiteDefinition, SiteKey } from "../shared/contracts";
import {
  SITE_PARTITION,
  SITE_VIEW_SECURITY,
  type DiagnosticSiteInput
} from "./diagnostics";
import { PostAuthReloadTracker } from "./auth-navigation";
import { PageLifecycle } from "./page-lifecycle";
import { navigationDisposition } from "./navigation";
import { SiteNavigationPolicy } from "./navigation-guard";
import { reassertPainting } from "./paint-recovery";
import { allowAppNavigationUnload } from "./app-navigation-unload";
import { ExternalOpenGate, handsOffToBrowser } from "./site-external-links";
import { attachSiteCompatCss } from "./site-compat-css";

export type SiteWebRtcPolicy = "default" | "disable_non_proxied_udp";

interface SiteViewCallbacks {
  readonly onLoading: () => void;
  readonly onReady: () => void;
  readonly onFailure: (code: number) => void;
  readonly onCrash: (reason: string) => void;
  // 站点视图里点到的外部链接（回答里的引用来源、页脚的隐私条款…）。视图本身绝不导航过去，
  // 交给用户自己的浏览器打开——这既保住「格子里永远是这个站」的不变量，也让引用链接可用。
  // 不接这条回调的话它们是**静默无反应**：will-navigate 被拦、window.open 被 deny，都没有任何提示。
  readonly onExternal: (url: string) => void;
  // 已应用代理为 custom 时禁止非代理 UDP（spec §3.2）；新视图在这里读当前值，已有视图由 proxy-runtime 遍历更新。
  readonly webrtcPolicy: () => SiteWebRtcPolicy;
}

interface WebPreferencesReadback {
  readonly sandbox?: boolean;
  readonly contextIsolation?: boolean;
  readonly nodeIntegration?: boolean;
  readonly webSecurity?: boolean;
}

// getLastWebPreferences exists in the Electron runtime but not in its typings.
// Missing values fail closed: the snapshot then reports an insecure view rather
// than quietly trusting the constant we were trying to verify.
function lastWebPreferences(contents: WebContents): WebPreferencesReadback {
  const readback = (contents as unknown as {
    getLastWebPreferences?: () => WebPreferencesReadback | null;
  }).getLastWebPreferences;
  return (typeof readback === "function" ? readback.call(contents) : null) ?? {};
}

export function diagnosticSitesForViews(
  sites: readonly SiteDefinition[],
  views: ReadonlyMap<SiteKey, WebContentsView>,
  siteSession: Session,
  attached: ReadonlySet<SiteKey>
): DiagnosticSiteInput[] {
  return sites.flatMap((site) => {
    const view = views.get(site.key);
    if (!view || view.webContents.isDestroyed()) return [];
    // Read the values the view was actually created with instead of echoing the
    // constant back: copying SITE_VIEW_SECURITY into the snapshot made the smoke
    // assertion pass even if createSiteView stopped spreading it.
    const prefs = lastWebPreferences(view.webContents);
    return [{
      site: site.key,
      webContentsId: view.webContents.id,
      partition: SITE_PARTITION,
      sameSession: view.webContents.session === siteSession,
      sandbox: prefs.sandbox === true,
      contextIsolation: prefs.contextIsolation === true,
      nodeIntegration: prefs.nodeIntegration === true,
      webSecurity: prefs.webSecurity !== false,
      attached: attached.has(site.key),
      bounds: view.getBounds()
    }];
  });
}

export function createSiteView(
  site: SiteDefinition,
  callbacks: SiteViewCallbacks
): WebContentsView {
  const view = new WebContentsView({
    webPreferences: {
      preload: SITE_WINDOW_PRELOAD_WEBPACK_ENTRY,
      partition: SITE_PARTITION,
      ...SITE_VIEW_SECURITY,
      backgroundThrottling: false,
      spellcheck: true
    }
  });
  const contents = view.webContents;
  contents.setWebRTCIPHandlingPolicy(callbacks.webrtcPolicy());
  const authRecovery = new PostAuthReloadTracker(site.key === "gemini");
  // 页面阶段由 PageLifecycle 定夺（两条坑的说明见 page-lifecycle.ts）：子帧不改阶段，
  // 加载失败不被紧随的 did-finish-load 洗回就绪。
  const lifecycle = new PageLifecycle();
  contents.on("did-start-navigation", (details) => {
    if (lifecycle.startNavigation(details.isMainFrame, details.isSameDocument, details.url)) callbacks.onLoading();
  });
  contents.on("did-finish-load", () => {
    if (!lifecycle.finishLoad()) return;
    if (authRecovery.shouldReload(navigationDisposition(site, contents.getURL()))) {
      allowAppNavigationUnload(contents);
      contents.reload();
      return;
    }
    callbacks.onReady();
  });
  contents.on("did-fail-load", (_event, code, _description, _url, isMainFrame) => {
    if (lifecycle.failLoad(code, isMainFrame)) callbacks.onFailure(code);
  });
  contents.on("render-process-gone", (_event, details) => callbacks.onCrash(details.reason));

  const policy = new SiteNavigationPolicy(site);
  // 转交系统浏览器须有近期用户输入、一次输入一次（见 site-external-links.ts）：第三方帧不能凭空反复拉起浏览器。
  const externalGate = new ExternalOpenGate();
  contents.on("input-event", (_event, input) => externalGate.noteInput(input?.type));
  const handOff = (url: string) => { if (externalGate.take()) callbacks.onExternal(url); };
  const guardNavigation = (isRedirect: boolean) => (event: Electron.Event<{
    readonly url: string;
    readonly isMainFrame: boolean;
  }>) => {
    const decision = policy.handleNavigation(event.url, event.isMainFrame, isRedirect);
    authRecovery.observe(decision.disposition, event.isMainFrame);
    if (decision.allow) return;
    event.preventDefault();
    // 拦下的主帧导航不会再有 did-finish-load：阶段还原到发起前（旧文档仍在），否则永久 loading（page-lifecycle.ts ③）。
    if (event.isMainFrame && lifecycle.cancelNavigation(isRedirect ? undefined : event.url) === "ready") callbacks.onReady();
    // 拦下之后要给用户一个去处，否则点了毫无反应。只有「用户主动点出去」的那类才转交外部浏览器：
    // 外部域或明文 http + 主帧 + 非重定向。服务端 302 与其余 block 类不转（前者是登录链中间态，后者本就该死掉）。
    if (handsOffToBrowser(decision.disposition, event.url) && event.isMainFrame && !isRedirect) {
      handOff(event.url);
    }
  };
  // will-navigate 是渲染端意图（恒主帧，程序化 loadURL/reload 不触发）；will-redirect 是
  // 服务端 302（任意帧）。两者对 external 的放行规则不同，故分别标记来源。
  contents.on("will-navigate", guardNavigation(false));
  contents.on("will-redirect", guardNavigation(true));
  // did-navigate 是主帧实际提交（loadURL/reload/window.open 改写的加载都会触发），是唯一
  // 可靠的「auth 流进入/退出」信号——按意图武装会给钓鱼跳板留缝。
  contents.on("did-navigate", (_event, url) => policy.commit(url));
  // 被遮挡时提交的跨文档导航会让新文档的渲染部件以 hidden 诞生、永久停帧（I1，见 paint-recovery.ts）；
  // 每次主帧提交后重申一次「不节流」把它救回来。当前值不是 false（空闲节流实验接管中）时不动。
  contents.on("did-navigate", () => reassertPainting(contents));
  attachSiteCompatCss(site, contents);
  // window.open carries no originating frame, so it can come from any embedded
  // third-party frame. It is never allowed to raise a real window; the policy
  // only decides whether the target may replace the guarded view (same-site
  // pages, and login domains while on the site or inside an active auth flow).
  contents.setWindowOpenHandler(({ url }) => {
    const decision = policy.handleWindowOpen(url, contents.getURL());
    const rewrite = decision.rewrite;
    // Account only for the navigation we perform ourselves; a claim of
    // "main frame" from the opener would be worth nothing here.
    authRecovery.observe(decision.disposition, rewrite);
    // 失败由 did-fail-load 收口；不接住拒绝就是未处理拒绝。
    if (rewrite) contents.loadURL(url).catch(() => undefined);
    // 回答里的引用链接绝大多数是 target="_blank"，走的正是这条。不转交就是静默无反应。
    else if (handsOffToBrowser(decision.disposition, url)) handOff(url);
    return { action: "deny" };
  });
  return view;
}
