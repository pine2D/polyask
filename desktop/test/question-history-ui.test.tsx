import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { getCopy } from '../src/shared/copy';
import { QuestionHistoryList } from '../src/renderer/question-history-list';
import { QuestionHistoryReader } from '../src/renderer/question-history-reader';
import { mountDom } from './ui/dom-harness';
import { answerState, questionDay } from '../src/renderer/question-history-model';
import { questionFixture, questionAnswerFixture } from './question-fixtures';
const copy = getCopy('zh-CN');
const noop = () => {};
const answerFixture = (id: string) => ({ ...questionAnswerFixture(id), capture: 'unknown' as const });
test('each history copy button includes its visible object name and icon', async () => {
  const h = await mountDom(<QuestionHistoryReader detail={{ question: questionFixture(), answers: [] }} sites={[]}
    copy={copy} busy={false} onRestore={noop} onReask={noop} onDelete={noop} onAnnounce={noop} />);
  try {
    for (const name of [copy.questionCopy, copy.questionCopyPrompt]) {
      const button = h.document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
      assert.equal(button.textContent, name, 'the visible label belongs to the click target');
      assert.ok(button.querySelector('svg'));
      assert.equal(button.disabled, name === copy.questionCopy, 'only the original can be copied without a saved answer');
    }
  } finally { await h.close(); }
});
test('history separates restore, copies and menu buttons and never renders raw markup', () => {
  const q = questionFixture();
  const html = renderToStaticMarkup(<QuestionHistoryList copy={copy} locale="zh-CN" busy={false}
    items={[{ ...q, text: '<script>test</script>', savedSites: 1, answers: [answerFixture(q.id)] }]}
    onRestore={noop} onRead={noop} onReask={noop} onDelete={noop} />);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes(copy.questionCopies));
  let depth = 0;
  for (const match of html.matchAll(/<\/?button\b[^>]*>/g)) { depth += match[0].startsWith('</') ? -1 : 1; assert.ok(depth >= 0 && depth <= 1); }
  assert.equal(depth, 0);
});
test('reader presents uncertain completion and image limitations without claiming full answers', () => {
  const q = { ...questionFixture(), inputImageCount: 2 };
  const html = renderToStaticMarkup(<QuestionHistoryReader detail={{ question: q, answers: [answerFixture(q.id)] }} copy={copy} sites={[]} busy={false}
    onRestore={noop} onReask={noop} onDelete={noop} onAnnounce={noop} />);
  assert.ok(html.includes(copy.questionStateUnknown));
  assert.ok(html.includes('2 张图片'));
  assert.equal(answerState({ submission: 'unconfirmed', capture: 'unknown' }, copy), `${copy.questionSubmissionUnconfirmed} · ${copy.questionStateUnknown}`);
  const now = new Date(2026, 8, 21, 0, 1).getTime();
  assert.equal(questionDay(now - 120000, now, copy), copy.questionYesterday);
});

test('a history detail without saved attempts keeps a named snapshot disclosure', async () => {
  const h = await mountDom(<QuestionHistoryReader detail={{ question: questionFixture(), answers: [] }}
    copy={copy} sites={[]} busy={false} onRestore={noop} onReask={noop} onDelete={noop} onAnnounce={noop} />);
  try {
    assert.equal(h.document.querySelector('.question-answer-info summary')?.textContent?.trim(), copy.questionNoAnswer);
  } finally { await h.close(); }
});
test('inactive history never overrides a new-session confirmation surface', async () => {
  const { questionHistorySurface } = await import('../src/renderer/question-history-model');
  assert.equal(questionHistorySurface(false, false), null);
  assert.equal(questionHistorySurface(true, true), 'question-history');
  assert.equal(questionHistorySurface(true, false), 'sites');
});
test('reusing history warns about replacing attachments even when draft text is unchanged', async () => {
  const { questionReaskWarning } = await import('../src/renderer/question-history-model');
  assert.equal(questionReaskWarning('same', 0, 'same', 0, copy), '');
  assert.match(questionReaskWarning('same', 1, 'same', 0, copy), /当前提问框里的附图将被移除/);
  assert.match(questionReaskWarning('', 0, 'image question', 4, copy), /原提问附有 4 张图，发送前核对附图/);
  const q = { ...questionFixture(), inputImageCount: 4, savedSites: 0, answers: [] };
  const html = renderToStaticMarkup(<QuestionHistoryList copy={copy} locale="zh-CN" busy={false} items={[q]}
    onRestore={noop} onRead={noop} onReask={noop} onDelete={noop} />);
  assert.match(html, /4 张图/);
  assert.equal(html.includes('不保存或同步原图'), false);
});

test('history prioritizes titles and dates while surfacing incomplete captures and image requests', async () => {
  const base = questionFixture(), answer = { ...questionAnswerFixture(base.id), capture: 'complete' as const };
  const row = { ...base, createdAt: new Date(1970, 9, 1).getTime(), savedSites: base.sites.length, answers: [answer] };
  const render = (item = row) => <QuestionHistoryList copy={copy} locale="zh-CN" busy={false} items={[item]}
    onRestore={noop} onRead={noop} onReask={noop} onDelete={noop} />;
  const h = await mountDom(render());
  try {
    assert.equal(h.document.querySelector('.question-saved') === null, true, 'complete captures do not repeat a saved fraction');
    assert.equal(h.document.querySelector('.question-meta time')?.textContent, '1970年10月1日');
    assert.equal(h.document.querySelector('.question-restore')?.closest('details') !== null, true, 'restore remains explicitly reachable in the menu');
    await h.render(render({ ...row, savedSites: 0, inputImageCount: 2 }));
    assert.equal(h.document.querySelector('.question-saved')?.textContent?.includes('0/'), true);
    assert.equal(h.document.querySelector('.question-images')?.textContent?.includes('2'), true);
    assert.equal(h.document.querySelector('.question-main')?.getAttribute('aria-describedby'), `question-meta-${row.id}`);
  } finally { await h.close(); }
});
for (const locale of ['en', 'zh-CN', 'zh-TW']) {
  test(`${locale}: history distinguishes all observation outcomes from legacy unrecorded attempts`, () => {
    const copy = getCopy(locale);
    for (const selection of [
      { requested: 'think', outcome: 'preferred', observed: 'think', model: 'Example Pro' },
      { requested: 'think', outcome: 'alternative', observed: 'think', model: 'Example Light' },
      { requested: 'think', outcome: 'mode_only', observed: 'think' },
      { requested: 'think', outcome: 'unconfirmed' }, null
    ] as const) {
      const answer = { ...questionAnswerFixture(), schema: 6 as const,
        observation: selection ? { questionId: 'q-a', site: 'claude' as const, attempt: 1, observedAt: 10, selection } : null };
      const html = renderToStaticMarkup(<QuestionHistoryReader detail={{ question: questionFixture(), answers: [answer] }}
        copy={copy} sites={[]} busy={false} onRestore={noop} onReask={noop} onDelete={noop} onAnnounce={noop} />);
      assert.equal(html.includes(copy.observationTitle), true);
      assert.equal(html.includes(copy.observationNote), true);
      if (!selection) assert.equal(html.includes(copy.observationMissing), true);
      else if ('model' in selection && typeof selection.model === 'string') assert.equal(html.includes(selection.model), true);
      else assert.equal(html.includes('Example Pro') || html.includes('Example Light'), false);
    }
  });
}
