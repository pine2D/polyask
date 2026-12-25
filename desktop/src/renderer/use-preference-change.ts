import { useEffect, useRef, useState } from 'react';
import { useActionFocus } from './use-action-focus';

// 单选保存失败时，键盘应从实际生效的选项继续。独立开关仍回到自身。
export function acceptedPreference(target: HTMLElement) {
  return target.matches('input[type=radio]')
    ? target.closest('fieldset')?.querySelector<HTMLInputElement>('input[type=radio]:checked') ?? target
    : target;
}

export function usePreferenceChange(blocked: boolean) {
  const [pending, setPending] = useState(false), [failed, setFailed] = useState(false);
  const mounted = useRef(true), inFlight = useRef(false);
  const remember = useActionFocus(blocked || pending, acceptedPreference);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const save = async (action: () => Promise<void>) => {
    if (inFlight.current || blocked) return;
    const finish = remember();
    inFlight.current = true; setPending(true); setFailed(false);
    try { await action(); }
    catch { if (mounted.current) setFailed(true); }
    finally { finish(true); inFlight.current = false; if (mounted.current) setPending(false); }
  };
  return { pending, failed, save };
}
