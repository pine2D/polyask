import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import type { DesktopCopy } from '../shared/copy';
import type { SiteDefinition } from '../shared/contracts';
import type { PromptTemplate } from '../shared/prompt-library';
import type { ActiveWorkspaceGroup } from '../shared/workspace';
import type { Tier } from '../shared/protocol';
import { promptVariables } from '../shared/prompt-variables';
import { taskSetupPrompt, type TaskPreset, type TaskSetupPlan } from '../shared/task-setup';
import { holdExternalNavigation } from './external-navigation-lock';
import { FolderModal } from './folder-modal';
import { ConfirmDialog } from './confirm-dialog';
import { SiteGlyph } from './ui-primitives';
import type { useTaskSetup } from './use-task-setup';
import './task-setup.css';

type Setup = ReturnType<typeof useTaskSetup>;
export function TaskSetup({setup,copy,sites,templates,groups}: {
  setup: Setup; copy: DesktopCopy; sites: readonly SiteDefinition[]; templates: readonly PromptTemplate[];
  groups: readonly ActiveWorkspaceGroup[];
}): React.JSX.Element {
  useLayoutEffect(holdExternalNavigation, []);
  const session = setup.session!;
  const [preset,setPreset] = useState<TaskPreset>('compare');
  const [text,setText] = useState(session.prompt || copy.taskSetupComparePrompt);
  const [dimensions,setDimensions] = useState(copy.taskSetupCompareDimensions);
  const [output,setOutput] = useState(copy.taskSetupCompareOutput);
  const [template,setTemplate] = useState<PromptTemplate | undefined>();
  const [group,setGroup] = useState<ActiveWorkspaceGroup | undefined>();
  const [tier,setTier] = useState<Tier>(null);
  const [variables,setVariables] = useState<Record<string,string>>({});
  const [confirmation,setConfirmation] = useState<TaskSetupPlan | null>(null);
  const base = template?.text ?? text;
  const preview = taskSetupPrompt(base,variables,dimensions,output,{dimensions:copy.taskSetupDimensions,output:copy.taskSetupOutput},!!template);
  const scope = group?.sites ?? session.sites;
  const applyButton = useRef<HTMLButtonElement>(null);
  const returnToApply = useRef(false);
  useLayoutEffect(() => {
    if (confirmation || setup.pending || !returnToApply.current) return;
    returnToApply.current = false;
    if (document.activeElement === document.body) applyButton.current?.focus({ preventScroll: true });
  }, [confirmation, setup.pending, setup.error]);
  const choosePreset = (value: TaskPreset) => {
    setup.edit(); setPreset(value);
    const values = value === 'compare' ? [copy.taskSetupCompareDimensions,copy.taskSetupCompareOutput]
      : value === 'verify' ? [copy.taskSetupVerifyDimensions,copy.taskSetupVerifyOutput]
      : [copy.taskSetupReviseDimensions,copy.taskSetupReviseOutput];
    setDimensions(values[0]); setOutput(values[1]);
    if (!session.prompt && text === (preset === 'compare' ? copy.taskSetupComparePrompt : preset === 'verify' ? copy.taskSetupVerifyPrompt : copy.taskSetupRevisePrompt)) {
      setText(value === 'compare' ? copy.taskSetupComparePrompt : value === 'verify' ? copy.taskSetupVerifyPrompt : copy.taskSetupRevisePrompt);
    }
  };
  return <><FolderModal suspended={!!confirmation} copy={copy} title={copy.taskSetup} busy={false} onCancel={setup.close} className="task-setup">
    <p className="task-setup-intro">{copy.taskSetupHint}</p>
    <div className="task-setup-body" aria-busy={setup.pending}>
    <div className="task-setup-editor">
    <section className="task-setup-content" aria-labelledby="task-setup-content-title">
      <h3 id="task-setup-content-title">{copy.taskSetupContent}</h3>
      <div className="task-setup-fields">
      <label>{copy.taskSetupPreset}<select name="task-preset" value={preset} onChange={event=>choosePreset(event.target.value as TaskPreset)}>
        <option value="compare">{copy.taskSetupCompare}</option><option value="verify">{copy.taskSetupVerify}</option><option value="revise">{copy.taskSetupRevise}</option>
      </select></label>
      <label>{copy.taskSetupTemplate}<select name="task-template" value={template?.id ?? ''} onChange={event=>{
        setup.edit(); setTemplate(templates.find(item=>item.id===event.target.value)); setVariables({});
      }}><option value="">{copy.taskSetupNoTemplate}</option>{templates.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      {!template ? <label className="task-setup-wide">{copy.taskSetupText}<textarea name="task-text" rows={5} value={text} onChange={event=>{setup.edit();setText(event.target.value);}}/></label> : null}
      {(template ? promptVariables(base) : []).map((name,index)=><label className="task-setup-wide" key={name}>{name}<textarea rows={2} name={`task-variable-${index}`} value={variables[name] ?? ''}
        onChange={event=>{setup.edit();setVariables(previous=>({...previous,[name]:event.target.value}));}}/></label>)}
      <label>{copy.taskSetupDimensions}<textarea name="task-dimensions" rows={3} value={dimensions} onChange={event=>{setup.edit();setDimensions(event.target.value);}}/></label>
      <label>{copy.taskSetupOutput}<textarea name="task-output" rows={3} value={output} onChange={event=>{setup.edit();setOutput(event.target.value);}}/></label>
      </div>
    </section>
    <section className="task-setup-delivery" aria-labelledby="task-setup-delivery-title">
      <h3 id="task-setup-delivery-title">{copy.taskSetupDelivery}</h3>
      <div className="task-setup-fields">
      <label>{copy.taskSetupGroup}<select name="task-group" value={group?.id ?? ''} onChange={event=>{setup.edit();setGroup(groups.find(item=>item.id===event.target.value));}}>
        <option value="">{copy.taskSetupCurrentGroup}</option>{groups.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label>{copy.taskSetupTier}<select name="task-tier" value={tier ?? ''} onChange={event=>{setup.edit();setTier(event.target.value ? event.target.value as Tier : null);}}>
        <option value="">{copy.taskSetupKeepTier}</option><option value="think">{copy.think}</option><option value="fast">{copy.fast}</option>
      </select></label>
      </div>
    </section>
    </div>
    <section className="task-setup-preview" aria-labelledby="task-setup-preview-title">
      <div className="task-setup-preview-head"><h3 id="task-setup-preview-title">{copy.taskSetupPreview}</h3><p id="task-setup-preview-hint">{copy.taskSetupPreviewHint}</p></div>
      <textarea name="task-preview" aria-labelledby="task-setup-preview-title" aria-describedby="task-setup-preview-hint" readOnly rows={12} value={preview ?? base}/>
      <div className="task-setup-scope"><h4>{copy.taskSetupScope}</h4><p className="task-setup-scope-list" data-task-scope>{scope.length ? scope.map((key,index)=>{
        const label = sites.find(site=>site.key===key)?.label ?? key;
        return <Fragment key={key}>{index > 0 ? <span className="task-scope-sep" aria-hidden="true">{' · '}</span> : null}<span className="task-scope-chip"><SiteGlyph site={key}/><span>{label}</span></span></Fragment>;
      }) : copy.newSessionNoSites}</p></div>
    </section>
    </div>
    <footer>
      {setup.error ? <p className="task-setup-error" role="alert">{setup.error === 'stale' ? copy.taskSetupStale : copy.taskSetupFailed}</p> : null}
      {preview === null ? <p className="task-setup-invalid" role="status">{copy.templateInvalid}</p> : null}
      <div className="task-setup-footer-actions"><p>{copy.taskSetupApplyHint}</p>
      <button type="button" className="primary" ref={applyButton} data-task-apply disabled={setup.pending || preview === null || !scope.length} onClick={()=>{
      if (preview === null) return;
      const plan = {text:preview,sites:scope,tier,template,group};
      returnToApply.current = true;
      if (session.prompt.trim() || session.imageCount) setConfirmation(plan); else void setup.apply(plan);
    }}>{setup.pending ? copy.taskSetupApplying : copy.taskSetupApply}</button></div></footer>
  </FolderModal>
  {confirmation && <ConfirmDialog copy={copy} title={copy.taskSetupApply} message={copy.taskSetupConfirm}
    confirmLabel={copy.taskSetupApply} cancelLabel={copy.draftKeepEditing}
    onCancel={()=>setConfirmation(null)} onConfirm={()=>{setConfirmation(null); void setup.apply(confirmation);}}/>}</>;
}
