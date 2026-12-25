import { useEffect, useMemo, useRef, useState } from "react";

import type { CommandDescriptor, CommandId } from "../shared/commands";
import type { DesktopCopy } from "../shared/copy";
import type { MenuShortcut } from "../shared/protocol";
import type { PromptLibraryState } from "../shared/prompt-library";
import type { ActiveWorkspaceGroup } from "../shared/workspace";
import { shortcutLabel } from "./shortcut-label";
import { CloseIcon } from "./icons";
import { filterPaletteCommands, paletteGroupLabel, searchCommands, type PaletteCommand } from "./command-search";
import { shortcutReference } from './shortcut-reference';
import { moveListFocus, pageTabKeyAction, paletteKeyAction } from "./keyboard";
import { PromptLibrary } from "./prompt-library";
import { GettingStarted } from "./getting-started";

export type CommandPaletteMode = "commands" | "library" | "shortcuts" | "guide";
const PALETTE_MODES: readonly CommandPaletteMode[] = ["commands", "library", "shortcuts", "guide"];
const MODE_LABEL_KEYS = { commands: "commandPalette", library: "promptLibrary", shortcuts: "keyboardShortcuts", guide: "gettingStarted" } as const;

interface CommandPaletteProps {
  readonly copy: DesktopCopy;
  readonly commands: readonly CommandDescriptor[];
  readonly shortcutCommands?: readonly CommandDescriptor[];
  readonly pageCount?: number;
  readonly menuShortcuts: readonly MenuShortcut[];
  readonly groups: readonly ActiveWorkspaceGroup[];
  readonly library: PromptLibraryState;
  readonly draft: string;
  readonly isMac: boolean;
  readonly mode: CommandPaletteMode;
  readonly onModeChange: (mode: CommandPaletteMode) => void;
  readonly onExecute: (id: CommandId) => void;
  readonly onApplyGroup: (id: string) => void;
  readonly onInsertPrompt: (text: string) => void;
  readonly onSaveTemplate: (input: { readonly name: string; readonly text: string }) => void | Promise<boolean | void>;
  readonly onDeleteTemplate: (id: string) => void;
  readonly onClose: () => void;
}

function shortcutText(item: PaletteCommand, isMac: boolean): string {
  return [item.accelerator, ...item.aliases].filter((value): value is string => !!value).map(value => shortcutLabel(value, isMac)).join(" · ");
}

export function CommandPalette(props: CommandPaletteProps): React.JSX.Element {
  const [query, setQuery] = useState("");
  const [shortcutQuery, setShortcutQuery] = useState('');
  const shortcutMode = props.mode === 'shortcuts', searchable = shortcutMode || props.mode === 'commands';
  const searchQuery = shortcutMode ? shortcutQuery : query;
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const results = useMemo(() => searchCommands(query, props.commands, props.copy, {
    groups: props.groups,
    isMac: props.isMac
  }), [props.commands, props.copy, props.groups, props.isMac, query]);
  // 速查包含应用命令、提问框/站点的上下文键位，以及真实菜单里的其余快捷键。
  // 上下文键位与菜单参考项不带执行 ID，避免在面板内触发实际操作。
  const shortcuts = useMemo(() => shortcutReference(props.commands, props.copy, props.menuShortcuts,
    props.isMac, props.shortcutCommands, props.pageCount),
  [props.commands, props.copy, props.isMac, props.menuShortcuts, props.shortcutCommands, props.pageCount]);
  const filteredShortcuts = useMemo(() => filterPaletteCommands(shortcutQuery, shortcuts, props.copy, props.isMac),
    [shortcutQuery, shortcuts, props.copy, props.isMac]);
  const visible = props.mode === "commands" ? results : filteredShortcuts;

  useEffect(() => {
    if (searchable) inputRef.current?.focus();
    else tabRefs.current[PALETTE_MODES.indexOf(props.mode)]?.focus();
  }, [props.mode]);
  useEffect(() => setActiveIndex(0), [searchQuery, props.mode]);
  useEffect(() => {
    document.getElementById(`command-option-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, searchQuery, props.mode]);
  useEffect(() => {
    // 焦点落到 body 后仍可退出；冒泡阶段让输入法和嵌套确认框先处理 Escape。
    const onEscape = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || paletteKeyAction(event.key, event.isComposing, false, event.keyCode) !== "close") return;
      event.preventDefault();
      props.onClose();
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [props.onClose]);

  const run = (item: PaletteCommand | undefined): void => {
    if (!item || item.unavailable) return;
    if (item.groupId) props.onApplyGroup(item.groupId);
    else if (item.commandId) props.onExecute(item.commandId);
  };
  const onKeyDown = (event: React.KeyboardEvent): void => {
    const action = paletteKeyAction(event.key, event.nativeEvent.isComposing,
      searchable && event.target === inputRef.current, event.nativeEvent.keyCode);
    if (!action || action === "close" || event.defaultPrevented) return;
    event.preventDefault();
    if (action === "execute") run(visible[activeIndex]);
    else if (visible.length) setActiveIndex((activeIndex + (action === "next" ? 1 : -1) + visible.length) % visible.length);
  };
  const onTabKeyDown = (event: React.KeyboardEvent, index: number): void => {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    const action = pageTabKeyAction(event.key, index, PALETTE_MODES.length);
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    tabRefs.current[action.focus]?.focus();
    if (action.activate) props.onModeChange(PALETTE_MODES[action.focus]);
  };

  return (
    <main className="command-surface" aria-label={props.copy[MODE_LABEL_KEYS[props.mode]]} aria-keyshortcuts="Escape" onKeyDown={onKeyDown}
      onClick={(event) => { if (event.target === event.currentTarget) props.onClose(); }}>
      <section className="command-palette">
        <header>
          <div className="command-view-tabs" role="tablist">
            {PALETTE_MODES.map((mode, index) => (
              <button
                type="button"
                id={`command-tab-${mode}`}
                role="tab"
                aria-selected={props.mode === mode}
                aria-controls={mode === "guide" ? "getting-started-panel" : mode === "library" ? "prompt-library-panel" : "command-results"}
                tabIndex={props.mode === mode ? 0 : -1}
                ref={(element) => { tabRefs.current[index] = element; }}
                key={mode}
                onClick={() => props.onModeChange(mode)}
                onKeyDown={(event) => onTabKeyDown(event, index)}
              >{mode === "commands" ? props.copy.showCommands : mode === "library" ? props.copy.showPromptLibrary : props.copy[MODE_LABEL_KEYS[mode]]}</button>
            ))}
          </div>
          <button type="button" className="panel-close command-close" title={props.copy.closeCommandPalette} aria-label={props.copy.closeCommandPalette} onClick={props.onClose}><CloseIcon /></button>
        </header>
        {searchable ? (
          <div>
            <label className="command-search">
              <span className="sr-only">{shortcutMode ? props.copy.keyboardShortcuts : props.copy.commandPalette}</span>
              <input
                ref={inputRef}
                type="search"
                role="combobox"
                autoComplete="off"
                spellCheck={false}
                value={searchQuery}
                placeholder={shortcutMode ? props.copy.shortcutSearchPlaceholder : props.copy.commandSearchPlaceholder}
                aria-controls="command-results"
                aria-expanded="true"
                aria-activedescendant={visible[activeIndex] ? `command-option-${activeIndex}` : undefined}
                onChange={(event) => (shortcutMode ? setShortcutQuery : setQuery)(event.target.value)}
              />
            </label>
            {shortcutMode ? <p className="command-subtitle">{props.copy.shortcutReferenceHint}<br />{props.copy.siteZoomHint}</p> : null}
          </div>
        ) : null}
        {props.mode === "guide" ? <GettingStarted copy={props.copy} commands={props.commands} onExecute={props.onExecute} /> : props.mode === "library" ? <PromptLibrary
          copy={props.copy}
          draft={props.draft}
          templates={props.library.templates}
          history={props.library.history}
          onInsert={props.onInsertPrompt}
          onSave={props.onSaveTemplate}
          onDelete={props.onDeleteTemplate}
        /> : <div id="command-results" className="command-results" role="listbox" aria-labelledby={`command-tab-${props.mode}`}>
          {visible.length ? visible.map((item, index) => (
            <button
              type="button"
              id={`command-option-${index}`}
              role="option"
              tabIndex={index === activeIndex ? 0 : -1}
              aria-selected={index === activeIndex}
              aria-disabled={item.unavailable ? true : undefined}
              className={index === activeIndex ? "active" : ""}
              key={item.id}
              onKeyDown={moveListFocus}
              onMouseMove={event => {
                if ((event.movementX || event.movementY) && document.activeElement === inputRef.current) setActiveIndex(index);
              }}
              onMouseDown={event => {
                if (event.button !== 0) return;
                event.preventDefault();
                inputRef.current?.focus();
                setActiveIndex(index);
              }}
              onFocus={() => setActiveIndex(index)}
              onClick={() => run(item)}
            >
              <span><strong>{item.label}</strong><small>{paletteGroupLabel(props.copy, item.group)}{item.unavailable ? ` · ${item.unavailable}` : ''}</small></span>
              {shortcutText(item, props.isMac) ? <kbd>{shortcutText(item, props.isMac)}</kbd> : null}
            </button>
          )) : <p className="command-empty">{shortcutMode ? props.copy.shortcutSearchEmpty : props.copy.commandSearchEmpty}</p>}
        </div>}
        {props.mode === "commands" ? <footer>{props.copy.commandSearchHint}</footer> : null}
      </section>
    </main>
  );
}
