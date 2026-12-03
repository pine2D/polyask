import assert from 'node:assert/strict';
import test from 'node:test';
import { SITES } from '../src/main/sites';
import {
  attachSiteCompatCss,
  CHATGPT_SIDEBAR_COMPAT_CSS,
  compatCssForSiteUrl,
  SITE_NO_DRAG_CSS
} from '../src/main/site-compat-css';

interface InsertCall {
  readonly css: string;
  readonly options: { readonly cssOrigin?: string } | undefined;
}

function mockContents(initialUrl: string, options?: { readonly failNext?: boolean; readonly defer?: boolean }) {
  const listeners = new Map<string, Set<(...args: any[]) => void>>();
  let url = initialUrl, destroyed = false, seq = 0, failNext = options?.failNext ?? false;
  const inserted: InsertCall[] = [], removed: string[] = [];
  const pendingResolvers: Array<(key: string) => void> = [];
  const contents = {
    isDestroyed: () => destroyed,
    getURL: () => url,
    on: (event: string, fn: (...args: any[]) => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    },
    insertCSS: (css: string, opts?: { readonly cssOrigin?: string }) => {
      if (failNext) {
        failNext = false;
        return Promise.reject(new Error('transient_insert_error'));
      }
      inserted.push({ css, options: opts });
      const key = `css-${++seq}`;
      if (options?.defer) {
        return new Promise<string>((resolve) => { pendingResolvers.push(() => resolve(key)); });
      }
      return Promise.resolve(key);
    },
    removeInsertedCSS: async (key: string) => { removed.push(key); }
  };
  const emit = (event: string, ...args: any[]) => { listeners.get(event)?.forEach(fn => fn(...args)); };
  const flush = () => { while (pendingResolvers.length) pendingResolvers.shift()!(''); };
  return { contents, emit, flush, setUrl: (next: string) => { url = next; }, destroy: () => { destroyed = true; }, inserted, removed };
}

test('all sites neutralize remote app-region drag with user origin; only chatgpt site adds sidebar margin fix', async () => {
  const chatgpt = SITES.find(s => s.key === 'chatgpt')!;
  const claude = SITES.find(s => s.key === 'claude')!;
  const kimi = SITES.find(s => s.key === 'kimi')!;

  assert.equal(compatCssForSiteUrl(claude, 'https://claude.ai/new'), SITE_NO_DRAG_CSS);
  assert.equal(compatCssForSiteUrl(kimi, 'https://www.kimi.com/'), SITE_NO_DRAG_CSS);
  assert.equal(compatCssForSiteUrl(chatgpt, 'https://auth.openai.com/login'), SITE_NO_DRAG_CSS);
  assert.equal(
    compatCssForSiteUrl(chatgpt, 'https://chatgpt.com/'),
    `${SITE_NO_DRAG_CSS}\n${CHATGPT_SIDEBAR_COMPAT_CSS}`
  );
  // Uses initial (not no-drag) so Blink stays at kNone and avoids emitting per-node no-drag rects.
  assert.match(SITE_NO_DRAG_CSS, /-webkit-app-region:\s*initial\s*!important/);
  assert.match(SITE_NO_DRAG_CSS, /window-drag:\s*initial\s*!important/);

  const cl = mockContents('https://claude.ai/new');
  attachSiteCompatCss(claude, cl.contents as any);
  cl.emit('dom-ready');
  cl.emit('did-finish-load');
  await Promise.resolve();
  assert.deepEqual(cl.inserted, [{ css: SITE_NO_DRAG_CSS, options: { cssOrigin: 'user' } }]);

  const c = mockContents('https://chatgpt.com/');
  attachSiteCompatCss(chatgpt, c.contents as any);
  c.emit('dom-ready');
  c.emit('did-finish-load');
  await Promise.resolve();
  assert.deepEqual(c.inserted, [{
    css: `${SITE_NO_DRAG_CSS}\n${CHATGPT_SIDEBAR_COMPAT_CSS}`,
    options: { cssOrigin: 'user' }
  }]);
  // Blocked external navigation does not trigger did-navigate or drop injected CSS.
  c.emit('did-start-navigation', { isMainFrame: true, url: 'https://example.com/' });
  c.emit('did-finish-load');
  await Promise.resolve();
  assert.equal(c.inserted.length, 1);
  assert.equal(c.removed.length, 0);

  // Auth page gets no-drag only; returning to chatgpt.com re-injects both rules.
  c.setUrl('https://auth.openai.com/login');
  c.emit('did-navigate', {}, 'https://auth.openai.com/login', 200, 'OK');
  c.emit('dom-ready');
  await Promise.resolve();
  assert.equal(c.inserted.length, 2);
  assert.equal(c.inserted[1]!.css, SITE_NO_DRAG_CSS);

  c.setUrl('https://chatgpt.com/c/123');
  c.emit('did-navigate', {}, 'https://chatgpt.com/c/123', 200, 'OK');
  c.emit('dom-ready');
  await Promise.resolve();
  assert.equal(c.inserted.length, 3);
  assert.equal(c.inserted[2]!.css, `${SITE_NO_DRAG_CSS}\n${CHATGPT_SIDEBAR_COMPAT_CSS}`);
});

test('in-flight dom-ready deduplicates did-finish-load, retries after rejection, and cleans up stale navigation keys', async () => {
  const kimi = SITES.find(s => s.key === 'kimi')!;
  const retryMock = mockContents('https://www.kimi.com/', { failNext: true });
  attachSiteCompatCss(kimi, retryMock.contents as any);
  retryMock.emit('dom-ready');
  await new Promise((r) => setImmediate(r));
  assert.equal(retryMock.inserted.length, 0);
  retryMock.emit('did-finish-load');
  await Promise.resolve();
  assert.equal(retryMock.inserted.length, 1);

  const raceMock = mockContents('https://www.kimi.com/', { defer: true });
  attachSiteCompatCss(kimi, raceMock.contents as any);
  raceMock.emit('dom-ready');
  // did-finish-load arrives while dom-ready insertCSS is still in-flight: must not double-inject.
  raceMock.emit('did-finish-load');
  assert.equal(raceMock.inserted.length, 1);
  // Navigation commits before first insertCSS resolves: stale key is removed.
  raceMock.setUrl('https://www.kimi.com/chat/new');
  raceMock.emit('did-navigate', {}, 'https://www.kimi.com/chat/new', 200, 'OK');
  raceMock.flush();
  await Promise.resolve();
  assert.deepEqual(raceMock.removed, ['css-1']);
});
