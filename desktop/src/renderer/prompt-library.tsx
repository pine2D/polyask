import { useLayoutEffect, useMemo, useRef, useState } from "react";

import type { DesktopCopy } from "../shared/copy";
import type { PromptHistoryItem, PromptTemplate } from "../shared/prompt-library";
import { promptVariables } from "../shared/prompt-variables";
import { PromptTemplateEditor } from "./prompt-template-editor";
import { SaveIcon, TrashIcon } from "./icons";
import { useActionFocus } from "./use-action-focus";

interface PromptLibraryProps {
  readonly copy: DesktopCopy;
  readonly draft: string;
  readonly templates: readonly PromptTemplate[];
  readonly history: readonly PromptHistoryItem[];
  readonly onInsert: (text: string) => void;
  readonly onSave: (input: { readonly name: string; readonly text: string }) => void | Promise<boolean | void>;
  readonly onDelete: (id: string) => void;
}

export function PromptLibrary(props: PromptLibraryProps): React.JSX.Element {
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ name: string; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const selectedButton = useRef<HTMLButtonElement | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const rememberFocus = useActionFocus(saving, () => nameInput.current);
  useLayoutEffect(() => {
    if (editing || !selectedButton.current) return;
    (selectedButton.current.isConnected ? selectedButton.current : search.current)?.focus();
    selectedButton.current = null;
  }, [editing]);
  // 替换已有草稿不再弹确认：宿主直接替换并在底栏提供「撤销」（useDraftReplaceUndo）。
  const insert = (text: string) => props.onInsert(text);
  const choose = (item: { name: string; text: string }, button: HTMLButtonElement) => {
    if (!promptVariables(item.text).length) { insert(item.text); return; }
    selectedButton.current = button;
    setEditing(item);
  };
  const starters = [
    { name: props.copy.taskCompare, text: props.copy.taskCompareText },
    { name: props.copy.taskReview, text: props.copy.taskReviewText },
    { name: props.copy.taskTechnical, text: props.copy.taskTechnicalText }
  ];
  const needle = query.trim().toLocaleLowerCase();
  const templates = useMemo(() => props.templates.filter((item) =>
    !needle || `${item.name}\n${item.text}`.toLocaleLowerCase().includes(needle)
  ), [needle, props.templates]);
  const matchedStarters = starters.filter(item => !needle || `${item.name}\n${item.text}`.toLocaleLowerCase().includes(needle));
  const history = useMemo(() => props.history.filter((item) =>
    !needle || item.text.toLocaleLowerCase().includes(needle)
  ), [needle, props.history]);
  const save = async () => {
    if (saving || !name.trim() || !props.draft.trim()) return;
    const finishFocus = rememberFocus();
    setSaving(true); setSaveError("");
    try {
      const result = await props.onSave({ name: name.trim(), text: props.draft });
      if (result === false) setSaveError(props.copy.promptLibrarySaveFailed);
      else setName("");
    } catch { setSaveError(props.copy.promptLibrarySaveFailed); }
    finally { finishFocus(true); setSaving(false); }
  };
  return (
    <section id="prompt-library-panel" className="prompt-library" role="tabpanel" aria-labelledby="command-tab-library">
      <label className="command-search" hidden={!!editing}>
        <span className="sr-only">{props.copy.promptLibrarySearch}</span>
        <input ref={search} type="search" autoComplete="off" value={query} placeholder={props.copy.promptLibrarySearch} onChange={(event) => setQuery(event.target.value)} />
      </label>
      <div className="prompt-template-save" hidden={!!editing}>
        <input ref={nameInput} name="prompt-template-name" autoComplete="off" maxLength={80} value={name} disabled={saving} placeholder={props.copy.promptTemplateName} aria-label={props.copy.promptTemplateName} onChange={(event) => { setName(event.target.value); setSaveError(""); }} />
        <button type="button" disabled={saving || !name.trim() || !props.draft.trim()} onClick={() => { void save(); }}><SaveIcon />{props.copy.saveCurrentPrompt}</button>
        {saveError ? <p className="prompt-template-error" role="status">{saveError}</p> : null}
      </div>
      <div className="prompt-library-results">
        {editing ? <PromptTemplateEditor copy={props.copy} template={editing} onApply={insert} onBack={() => setEditing(null)} /> : null}
        <div hidden={!!editing}>
        <p className="template-variable-hint">{props.copy.templateVariableHint}</p>
        {matchedStarters.length ? <h2>{props.copy.taskTemplates}</h2> : null}
        {matchedStarters.map(item => <button type="button" className="prompt-history-item" key={item.name} onClick={event => choose(item, event.currentTarget)}>{item.name}</button>)}
        {templates.length ? <h2>{props.copy.promptTemplates}</h2> : null}
        {templates.map((item) => (
          <div className="prompt-library-item" key={item.id}>
            <button type="button" title={item.text} onClick={event => choose(item, event.currentTarget)}><strong>{item.name}</strong><small>{item.text}</small></button>
            <button type="button" title={props.copy.deleteTemplate} aria-label={`${props.copy.deleteTemplate}: ${item.name}`} onClick={() => {
              search.current?.focus();
              props.onDelete(item.id);
            }}><TrashIcon /></button>
          </div>
        ))}
        {history.length ? <h2>{props.copy.recentQuestions}</h2> : null}
        {history.map((item) => <button type="button" className="prompt-history-item" title={item.text} key={item.id} onClick={() => insert(item.text)}>{item.text}</button>)}
        {!matchedStarters.length && !templates.length && !history.length ? <p className="command-empty">{props.copy.promptLibraryEmpty}</p> : null}
        </div>
      </div>
    </section>
  );
}
