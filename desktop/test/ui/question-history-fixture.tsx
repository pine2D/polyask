import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QuestionHistory } from '../../src/renderer/question-history';
import { FeedbackProvider } from '../../src/renderer/feedback-provider';
import { setShellApi } from '../../src/renderer/shell-api';
import { getCopy } from '../../src/shared/copy';
import type { QuestionDetail, QuestionSummary } from '../../src/shared/question-history';
import '../../src/renderer/styles.css';
const locale = new URLSearchParams(location.search).get('locale') || 'en';
document.documentElement.lang = locale;
const copy = getCopy(locale);
const scenario = new URLSearchParams(location.search).get('scenario');
const ticks = new Map<number, () => void>();
let tickId = 0;
window.setInterval = ((run: () => void) => { ticks.set(++tickId, run); return tickId; }) as typeof window.setInterval;
window.clearInterval = ((id?: number) => { ticks.delete(id!); }) as typeof window.clearInterval;
const pause = () => new Promise(resolve => setTimeout(resolve, 30));
function check(ok: unknown, message: string): asserts ok { if (!ok) throw new Error(message); }
const tick = async () => { for (const run of [...ticks.values()]) run(); await pause(); };
let rows: QuestionSummary[] = Array.from({ length: 120 }, (_, i) => ({ schema: 4, id: `q${i}`, updatedAt: 2000, deviceId: 'fixture', sites: ['claude'], requestedTier: null, inputImageCount: 0, text: `Question ${i}`, createdAt: 1000 - i, savedSites: 0, answers: [] }));
let pending: (() => void)[] = [], delay = false, delayedDetailReads = 0;
setShellApi({
  setQuestionPanel: async () => {}, setSurface: async () => {}, onQuestionSaveFailed: () => () => {},
  listLegacyQuestions: async () => ({ items: [], cursor: null }),
  listQuestions: async ({ cursor }: { cursor?: string }) => {
    const start = cursor ? rows.findIndex(q => q.id === cursor) + 1 : 0;
    const items = rows.slice(start, start + 50);
    const value = { items, cursor: start + 50 < rows.length ? items.at(-1)!.id : null };
    if (delay) await new Promise<void>(resolve => pending.push(resolve));
    return value;
  },
  deleteQuestion: async (id: string) => { rows = rows.filter(q => q.id !== id); },
  getQuestion: async (id: string): Promise<QuestionDetail> => {
    if (delay) delayedDetailReads++;
    const value: QuestionDetail = { question: rows.find(q => q.id === id)!, answers: (scenario === 'source-links' || scenario === 'observation') ? [{
      schema: 6, observation: { questionId: id, site: 'claude', attempt: 1, observedAt: 1500,
        selection: { requested: 'think', observed: 'think', outcome: 'preferred', model: 'Example Pro' } }, id: 'a0', questionId: id, site: 'claude', attempt: 1, createdAt: 1000, updatedAt: 2000, deviceId: 'fixture',
      submission: 'submitted', submissionCode: null, conversationUrl: null, capture: 'complete', captureCode: null,
      answerMarkdown: '[First source](https://example.com/first)\n\n[Second source](https://example.com/second)',
      capturedAt: 2000, truncated: false, sealedAt: 2000
    }] : [] };
    if (delay) await new Promise<void>(resolve => pending.push(resolve));
    return value;
  }
} as any);
const noop = () => {};
function App() {
  const [open, setOpen] = useState(true);
  return <FeedbackProvider copy={copy}><QuestionHistory open={open} copy={copy} sites={[]} draft="" busy={false}
    onBlockingChange={noop} onOpen={() => setOpen(true)} onClose={() => setOpen(false)} onDraft={noop} /></FeedbackProvider>;
}
createRoot(document.getElementById('root')!).render(<App />);
const click = async (selector: string) => { const node = document.querySelector<HTMLButtonElement>(selector); check(node, `missing ${selector}`); node.click(); await pause(); };
const cards = () => document.querySelectorAll('.question-main');
const openFirst = async () => {
  await click('.question-main');
  for (let attempt = 0; attempt < 100 && !document.querySelector('.question-reader'); attempt++) await pause();
  check(document.querySelector('.question-reader') !== null, 'first saved answer is ready');
};
const queueRefresh = async () => {
  for (let attempt = 0; attempt < 100 && !pending.length; attempt++) await tick();
  check(pending.length > 0, 'a delayed refresh is queued before leaving the saved answer');
};
async function run() {
  while (cards().length !== 50) await pause();
  if (scenario === 'observation') {
    await openFirst();
    await click('.question-answer-info summary');
    const text = document.querySelector('.question-observation')?.textContent || '';
    check(text.includes(copy.observationTitle) && text.includes('Example Pro') && text.includes(copy.observationNote), 'localized webpage observation and provenance are visible');
    (window as any).observationReady = true;
    while (!(window as any).observationDone) await pause();
  } else if (scenario === 'list-semantics') {
    (window as any).historyListReady = true;
    while (!(window as any).historyListDone) await pause();
  } else if (scenario === 'source-links') {
    await openFirst();
    check(document.querySelectorAll('.markdown-preview a[href]').length === 2, 'two plain source links rendered without diagram controls');
    document.querySelector<HTMLButtonElement>(`button[aria-label="${copy.questionMenu}"]`)!.focus();
    (window as any).historyNativeReady = true;
    while (!(window as any).historyNativeDone) await pause();
    check(!(window as any).historyNativeError, (window as any).historyNativeError);
  } else if (scenario === 'ime-composing' || scenario === 'ime-229') {
    await openFirst();
    let hostEscapes = 0;
    window.addEventListener('keydown', event => { if (event.key === 'Escape') hostEscapes++; });
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true,
      ...(scenario === 'ime-composing' ? { isComposing: true } : { keyCode: 229 }) });
    document.activeElement!.dispatchEvent(event); await pause();
    check(!event.defaultPrevented, 'IME Escape must retain native candidate cancellation');
    check(document.querySelector('.question-reader'), 'IME Escape must not leave history detail');
    check(hostEscapes === 0, 'IME Escape must not propagate to host cancellation');
  } else if (scenario === 'pages') {
    await click('.question-load-more'); check(cards().length === 100, 'second page loads');
    check(document.querySelector('[data-question-id="q75"] .question-saved') !== null, 'incomplete answer is visible past page one');
    const scroller = document.querySelector<HTMLElement>('.question-scroll')!;
    scroller.scrollTop = 900; const scroll = scroller.scrollTop;
    rows = [{ ...rows[0], id: 'new', text: 'New question', createdAt: 2000 }, ...rows.filter(q => q.id !== 'q60').map(q => q.id === 'q75' ? { ...q, savedSites: 1 } : q)];
    await tick(); await pause();
    check(document.querySelector('.question-title')?.textContent === 'New question', 'loaded pages must keep receiving new questions');
    check(!document.querySelector('[data-question-id="q60"]'), 'deleted records disappear from loaded pages');
    check(document.querySelector('[data-question-id="q99"]'), 'refresh must retain the loaded tail');
    check(document.querySelector('[data-question-id="q75"]') !== null && !document.querySelector('[data-question-id="q75"] .question-saved'), 'completed answer clears the attention state past page one');
    check(scroller.scrollTop >= scroll, 'refresh must not reset scroll to top');
  } else if (scenario === 'slow-list') {
    delay = true; await tick(); await tick(); await tick();
    delay = false; pending.shift()!(); await pause();
    check(document.querySelector('.question-scroll')?.getAttribute('aria-busy') === 'false', 'slow refresh must finish despite intervening polls');
  } else {
    await openFirst(); delay = true; await queueRefresh();
    if (scenario === 'back') await click('.question-header .question-back');
    else if (scenario === 'escape') {
      await click(`button[aria-label="${copy.questionMenu}"]`);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await pause();
      check(!document.querySelector('[role="menu"]') && document.querySelector('.question-reader'), 'first Escape closes only the action menu');
      check(document.activeElement === document.querySelector(`button[aria-label="${copy.questionMenu}"]`), 'menu Escape returns focus to its trigger');
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await pause();
    }
    else if (scenario?.startsWith('menu-')) {
      await click(`button[aria-label="${copy.questionMenu}"]`);
      (window as any).historyTabReady = true;
      while (document.querySelector('[role="menu"]')) await pause();
      await pause();
      const expected = scenario === 'menu-shift-tab' ? Array.from(document.querySelectorAll('.question-prompt-actions > button')).find(node => node.textContent === copy.questionReask) : document.querySelector('.question-site-tabs button');
      check(document.activeElement === expected, 'Tab closes the menu and stays within history in the expected order');
    }
    else if (scenario === 'close') await click('.panel-close');
    else if (scenario === 'switch') {
      await click('.question-header .question-back'); delay = false;
      check(!document.querySelector('.question-reader'), 'switch starts from the list');
      await click('[data-question-id="q1"] .question-main');
    } else if (scenario === 'delete') {
      await click(`button[aria-label="${copy.questionMenu}"]`);
      await click('[role="menu"] button.danger');
      delay = false; await click('.confirm-actions .primary');
    }
    else if (scenario === 'slow-detail') { await tick(); await tick(); }
    delay = false; pending.shift()!(); await pause();
    if (scenario === 'close') {
      const closing = document.querySelector('.question-history');
      check(!closing || closing.getAttribute('data-state') === 'closed' && closing.hasAttribute('inert'), 'late detail cannot reactivate exiting history');
      const deadline = Date.now() + 1000;
      while (document.querySelector('.question-history') && Date.now() < deadline) await pause();
      check(!document.querySelector('.question-history'), 'late detail cannot reopen closed history');
    }
    else if (scenario === 'switch') check(document.querySelector('.question-reader h2')?.textContent === 'Question 1', 'old detail must not replace the new selection');
    else if (scenario === 'delete') check(!document.querySelector('.question-reader') && !document.querySelector('[data-question-id="q0"]'), 'late detail must not restore a deleted question');
    else if (scenario === 'slow-detail') check(delayedDetailReads === 1, 'detail polling must not replace an in-flight read while the list refreshes independently');
    else if (scenario?.startsWith('menu-')) check(document.querySelector('.question-reader'), 'Tab keeps the history detail open');
    else check(cards().length === 50 && !document.querySelector('.question-reader'), 'late detail cannot reopen after returning to list');
  }
}
(window as any).historyResult = run().then(() => ({ ok: true }), error => ({ ok: false, error: String(error) }));
