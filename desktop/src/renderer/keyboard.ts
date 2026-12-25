export interface PromptKeyEvent {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly isComposing: boolean;
  readonly keyCode?: number;
}

export function commandKeyAction(
  event: PromptKeyEvent,
  submitBlocked = false
): "submit" | "collapse" | null {
  if (event.isComposing || event.keyCode === 229) return null;
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    return submitBlocked ? null : "submit";
  }
  return event.key === "Escape" ? "collapse" : null;
}

export function pageTabKeyAction(
  key: string,
  current: number,
  count: number
): { readonly focus: number; readonly activate: boolean } | null {
  if (count <= 1) return null;
  if (key === "Enter" || key === " ") return { focus: current, activate: true };
  if (key === "Home") return { focus: 0, activate: false };
  if (key === "End") return { focus: count - 1, activate: false };
  if (key !== "ArrowLeft" && key !== "ArrowRight") return null;
  const offset = key === "ArrowRight" ? 1 : -1;
  return { focus: (current + offset + count) % count, activate: false };
}

export function paletteKeyAction(
  key: string,
  isComposing: boolean,
  inSearch: boolean,
  keyCode?: number
): "close" | "next" | "previous" | "execute" | null {
  if (isComposing || keyCode === 229) return null;
  if (key === "Escape") return "close";
  if (!inSearch) return null;
  if (key === "ArrowDown") return "next";
  if (key === "ArrowUp") return "previous";
  return key === "Enter" ? "execute" : null;
}

/** 同级按钮组成的长列表只占一个 Tab 停靠点。方向键移动焦点，不模拟点击。 */
export function moveListFocus(event: React.KeyboardEvent<HTMLButtonElement>): void {
  if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
      event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const item = event.currentTarget;
  let next: Element | null | undefined;
  switch (event.key) {
    case 'ArrowUp': next = item.previousElementSibling; break;
    case 'ArrowDown': next = item.nextElementSibling; break;
    case 'Home': next = item.parentElement?.firstElementChild; break;
    case 'End': next = item.parentElement?.lastElementChild; break;
    default: return;
  }
  event.preventDefault();
  if (next instanceof HTMLElement) next.focus();
}
