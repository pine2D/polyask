import { useLayoutEffect, useRef } from 'react';

interface Attempt {
  readonly target: HTMLElement;
  readonly fileDialog: boolean;
  moved: boolean;
  ready: boolean;
  stop: () => void;
}

// 禁用控件会让 Chromium 将焦点移至 BODY；操作完成后仅恢复非主动丢失的焦点。
export function useActionFocus(busy: boolean, resolveTarget: (target: HTMLElement) => HTMLElement | null = target => target) {
  const pending = useRef<Attempt | null>(null);
  useLayoutEffect(() => () => { pending.current?.stop(); pending.current = null; }, []);
  useLayoutEffect(() => {
    const attempt = pending.current;
    if (busy || !attempt?.ready) return;
    const original = attempt.target, doc = original.ownerDocument;
    const restore = () => {
      if (pending.current !== attempt) return;
      pending.current = null; attempt.stop();
      if (attempt.moved || original.closest('[hidden],[inert]')) return;
      if (attempt.fileDialog && !doc.hasFocus()) return;
      if (doc.activeElement !== doc.body && doc.activeElement !== original) return;
      const target = resolveTarget(original);
      if (target?.isConnected && !target.matches(':disabled') && !target.closest('[hidden],[inert]')) target.focus({ preventScroll: true });
    };
    // 系统文件框可能先返回结果，后交还窗口焦点。等待期间继续尊重用户移焦。
    const win = doc.defaultView;
    if (win && attempt.fileDialog && !attempt.moved && !doc.hasFocus()) {
      // Chromium 在窗口激活时还会向当前控件分发焦点事件，等它结束再选目标。
      let frame: number | undefined;
      const activate = () => { frame = win.requestAnimationFrame(restore); };
      win.addEventListener('focus', activate, { once: true });
      return () => {
        win.removeEventListener('focus', activate);
        if (frame !== undefined) win.cancelAnimationFrame(frame);
      };
    }
    restore();
  });
  // 从确认框提交时，原始入口可以由调用者指定。
  return (mode?: 'file-dialog' | 'waiting-label', target: Element | null = document.activeElement) => {
    pending.current?.stop(); pending.current = null;
    if (!(target instanceof HTMLElement) || target === document.body) return (_restore: boolean) => {};
    const fileDialog = mode === 'file-dialog';
    const doc = target.ownerDocument, win = fileDialog ? null : doc.defaultView;
    const attempt: Attempt = { target, fileDialog, moved: false, ready: false, stop: () => {
      doc.removeEventListener('focusin', focus); doc.removeEventListener('keydown', key, true);
      doc.removeEventListener('pointerdown', move, true); win?.removeEventListener('blur', move);
    } };
    const move = () => { attempt.moved = true; };
    const key = (event: KeyboardEvent) => {
      // 进度文字临时代替禁用的按钮或选框。仅在原处拦住连续激活，不改变其它操作的按键语义。
      if (mode === 'waiting-label' && event.target === target && !attempt.moved && !event.isComposing && event.keyCode !== 229
        && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && [' ', 'Enter', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault(); return;
      }
      if (!['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) move();
    };
    const focus = (event: FocusEvent) => { if (event.target !== target && event.target !== doc.body) move(); };
    doc.addEventListener('focusin', focus); doc.addEventListener('keydown', key, true);
    doc.addEventListener('pointerdown', move, true); win?.addEventListener('blur', move);
    pending.current = attempt;
    return (restore: boolean) => {
      if (pending.current !== attempt) return;
      if (restore) attempt.ready = true;
      else { attempt.stop(); pending.current = null; }
    };
  };
}
