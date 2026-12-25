import { useLayoutEffect, useRef, useState, type FocusEvent } from 'react';
import { useActionFocus } from './use-action-focus';
import { acceptedPreference } from './use-preference-change';
import { resolveSettingsTarget, type SettingsCategory, type SettingsNavigationTarget, type SettingsTarget } from './settings-categories';

/** Category and scroll positions live only for this settings session. */
export function useSettingsSectionNavigation(initialSection: SettingsTarget | undefined, sectionRequest: number | undefined, closeLocked: boolean) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [currentSection, setCurrentSection] = useState<SettingsCategory>(() => resolveSettingsTarget(initialSection).category);
  const [revision, setRevision] = useState(0);
  const positions = useRef<Partial<Record<SettingsCategory, number>>>({});
  const current = useRef(currentSection), locked = useRef(closeLocked);
  locked.current = closeLocked;
  const pending = useRef<{ category: SettingsCategory; id: string; restore: boolean; focus: 'content' | 'navigation' } | null>(null);
  const navigate = (target: SettingsNavigationTarget, focus: 'content' | 'navigation' = 'content') => {
    if (locked.current) return;
    const next = resolveSettingsTarget(target);
    if (bodyRef.current) positions.current[current.current] = bodyRef.current.scrollTop;
    current.current = next.category;
    pending.current = { ...next, restore: next.id === `settings-category-${next.category}`, focus };
    setCurrentSection(next.category); setRevision(value => value + 1);
  };
  useLayoutEffect(() => {
    if (initialSection !== undefined) navigate(initialSection);
    // A request received during a destructive write is ignored, never replayed on unlock.
  }, [initialSection, sectionRequest]);
  useLayoutEffect(() => {
    const request = pending.current, body = bodyRef.current;
    if (!request || !body || request.category !== currentSection) return;
    pending.current = null;
    body.scrollTop = positions.current[currentSection] ?? 0;
    let target = body.ownerDocument.getElementById(request.id);
    if (request.id === 'backup-card-title') target = target?.closest('section')?.querySelector('button') ?? target;
    if (!target || target.closest('[hidden],[inert]')) return;
    if (!target.matches('summary,button,a[href],input,select,textarea,[tabindex]')) target.tabIndex = -1;
    if (!request.restore) target.scrollIntoView({ block: 'start' });
    if (request.focus === 'content') target.focus({ preventScroll: true });
  }, [currentSection, revision]);
  return { bodyRef, currentSection, navigate };
}

/** 外部同步沿用原有写入门禁。只补回被临时禁用打断的键盘位置。 */
export function useSettingsActionFocus(syncing: boolean, pending: boolean) {
  const passive = useActionFocus(syncing || pending, acceptedPreference);
  // React 提交 disabled 时原生 blur 可以先于合成事件发生，在提交前保留位置。
  const last = useRef<HTMLElement | null>(null);
  const onFocus = (event: FocusEvent<HTMLElement>) => { last.current = event.target; };
  const onBlur = (event: FocusEvent<HTMLElement>) => {
    if (event.relatedTarget || !event.target.matches(':disabled')) last.current = null;
  };
  useLayoutEffect(() => {
    const target = last.current;
    if (!target?.matches(':disabled')) return;
    last.current = null;
    const doc = target.ownerDocument;
    if (syncing && !pending && doc.hasFocus() && (doc.activeElement === target || doc.activeElement === doc.body)) {
      passive(undefined, target)(true);
    }
  });
  const latest = useRef({ failedStage: '' });
  const remember = useActionFocus(syncing || pending, target => {
    if (target.closest('.cloud-data-controls')) {
      return target.matches(':disabled') ? document.querySelector<HTMLInputElement>('[name=clear-cloud-confirmation]') : target;
    }
    const { failedStage } = latest.current;
    const stage = failedStage && document.getElementById(`sync-stage-${failedStage}`);
    if (stage && !stage.closest('[hidden],[inert]')) {
      stage.scrollIntoView?.({ block: 'nearest' });
      return stage;
    }
    return target.isConnected ? target : document.querySelector<HTMLButtonElement>('.sync-overview .settings-actions .primary');
  });
  const rememberAction = () => {
    latest.current = { failedStage: '' };
    return { request: latest.current, finish: remember() };
  };
  return { rememberAction, latest, onFocus, onBlur };
}
