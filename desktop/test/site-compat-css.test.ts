import assert from 'node:assert/strict';
import test from 'node:test';
import { SITES } from '../src/main/sites';
import { attachSiteCompatCss, CHATGPT_SIDEBAR_COMPAT_CSS } from '../src/main/site-compat-css';

function mockContents(initialUrl: string) {
  const listeners = new Map<string, Set<(...args: any[]) => void>>();
  let url = initialUrl, destroyed = false, seq = 0;
  const inserted: string[] = [], removed: string[] = [];
  const contents = {
    isDestroyed: () => destroyed,
    getURL: () => url,
    on: (event: string, fn: (...args: any[]) => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    },
    insertCSS: async (css: string) => {
      inserted.push(css);
      return `css-${++seq}`;
    },
    removeInsertedCSS: async (key: string) => { removed.push(key); }
  };
  const emit = (event: string, ...args: any[]) => { listeners.get(event)?.forEach(fn => fn(...args)); };
  return { contents, emit, setUrl: (next: string) => { url = next; }, destroy: () => { destroyed = true; }, inserted, removed };
}

test('ChatGPT sidebar compat CSS injects once per committed site document and ignores non-ChatGPT sites', async () => {
  const chatgpt = SITES.find(s => s.key === 'chatgpt')!;
  const gemini = SITES.find(s => s.key === 'gemini')!;
  const g = mockContents('https://gemini.google.com/app');
  attachSiteCompatCss(gemini, g.contents as any);
  g.emit('did-finish-load');
  await Promise.resolve();
  assert.equal(g.inserted.length, 0);

  const c = mockContents('https://chatgpt.com/');
  attachSiteCompatCss(chatgpt, c.contents as any);
  c.emit('did-finish-load');
  await Promise.resolve();
  assert.deepEqual(c.inserted, [CHATGPT_SIDEBAR_COMPAT_CSS]);
  // Duplicate did-finish-load on same document does not re-inject; blocked did-start does not remove.
  c.emit('did-start-navigation', { isMainFrame: true, url: 'https://example.com/' });
  c.emit('did-finish-load');
  await Promise.resolve();
  assert.equal(c.inserted.length, 1);
  assert.equal(c.removed.length, 0);
  // New committed document injects fresh CSS; auth page does not inject.
  c.setUrl('https://auth.openai.com/login');
  c.emit('did-navigate', {}, 'https://auth.openai.com/login', 200, 'OK');
  c.emit('did-finish-load');
  await Promise.resolve();
  assert.equal(c.inserted.length, 1);
  c.setUrl('https://chatgpt.com/c/123');
  c.emit('did-navigate', {}, 'https://chatgpt.com/c/123', 200, 'OK');
  c.emit('did-finish-load');
  await Promise.resolve();
  assert.equal(c.inserted.length, 2);
});
