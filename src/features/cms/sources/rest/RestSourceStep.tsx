// The Add source dialog's step for an API that returns JSON (REST), also drawn by Edit connection. The person gives
// the address and, when it needs one, the key and where it goes; Get sample fetches once through Stacki's guarded
// fetch in Desktop's main process (the key travels there once, typed, or is read from `.env`), and the step shows the
// lists found, the fields of the chosen one with their guessed types, the suggested page address field and the
// first items. Nothing is written here: the step hands the shell a spec to plan and review. Refusals are toasts;
// explanations are tooltips. Studio has no step: its menu row says why (registeredSteps.ts).
import { useEffect, useState } from 'react';
import type { RemoteResult } from '../../../../../shared/properties/cmsRemote';
import type { SourceStep } from '../../../../../shared/properties/cmsSources/csvSourceContract';
import { parseSourceURL, type RestConnection, type RestWritten } from '../../../../../shared/properties/cmsSources/rest/restSourceContract';
import { useTranslate, useTranslateDescribed } from '../../../../lib/i18n/useTranslate';
import type { DescribedTranslator, Translator } from '../../../../lib/i18n/localeContext';
import { reportActionToast, reportErrorToast } from '../../../../ui/errorNotices';
import type { KindStepProps, ReadyToReview } from '../addSource/sourceSteps';
import { StepFooter } from '../addSource/StepFooter';
import { addRestSource, editRestSource, ignoreEnvFile, restPreview, restStart } from './restBridge';
import { RestAddressField, RestKeyFields } from './RestConnectionFields';
import { RestFieldsPreview } from './RestFieldsPreview';
import { keyProblemText } from './restLabels';
import { RestSampleOptions } from './RestSampleOptions';
import { droppedAgainst, keyEnvOf, previewKeyOf, specOf, START, stateOfSpec, withPreview, type RestStepState } from './restStepModel';
import './restSource.css';

/** Edit connection: the source to set up again, as its config states it. */
export interface RestEditing {
  readonly collection: string;
  readonly connection: RestConnection;
}

// The state a step handed to the review, so Back opens it as the person left it (a typed key included, in memory only).
const stashed = new WeakMap<ReadyToReview, RestStepState>();

export function RestSourceStep(props: KindStepProps & { readonly editing?: RestEditing }) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const [state, setState] = useState<RestStepState>(() => restored(props));
  const [busy, setBusy] = useState(false);
  const envNames = useEnvNames(props.projectPath);
  const fetchSample = async (itemsPath: string | undefined, from: RestStepState) => {
    if (!URL.canParse(from.url.trim()) || !isHttps(from.url)) {
      reportErrorToast(translate('safeFetch.blockedScheme'));
      return;
    }
    const keyed = previewKeyOf(from);
    if ('problem' in keyed) {
      reportErrorToast(keyProblemText(keyed.problem, translate));
      return;
    }
    setBusy(true);
    const result = await restPreview(props.projectPath, { url: from.url.trim(), key: keyed.key, itemsPath });
    setBusy(false);
    if (!result.ok) {
      reportErrorToast(translateDescribed(result));
      return;
    }
    setState((current) => {
      const next = withPreview({ ...current, idField: itemsPath === current.itemsPath ? current.idField : undefined }, result.value);
      const kept = props.editing?.connection.spec.fields.map((field) => field.key);
      // Edit connection's first sample: fields the source did not keep start left out.
      return kept !== undefined && current.preview === undefined ? { ...next, dropped: droppedAgainst(result.value, kept) } : next;
    });
  };
  useAutoSample(props.editing, state, (from) => void fetchSample(from.itemsPath, from));
  const spec = envNames === undefined ? undefined : specOf(state, envNames);
  return (
    <>
      <div className="modal-body add-source-body csv-step rest-step">
        <RestAddressField
          url={state.url}
          host={state.preview?.host}
          busy={busy}
          locked={false}
          onURL={(url) => setState({ ...state, url, preview: undefined })}
          onFetch={() => void fetchSample(undefined, { ...state, itemsPath: undefined })}
        />
        <RestKeyFields
          state={state}
          envName={keyEnvOf(state, envNames ?? [])}
          onChange={(next) => setState({ ...state, ...next, ...(next.send === state.send ? {} : { snapshot: state.snapshot }) })}
        />
        {state.preview !== undefined && !busy && (
          <RestSampleOptions
            state={state}
            preview={state.preview}
            locked={props.editing !== undefined}
            onList={(path) => void fetchSample(path, state)}
            onChange={(next) => setState({ ...state, ...next })}
          />
        )}
        <RestFieldsPreview
          state={state}
          preview={state.preview}
          busy={busy}
          onKeep={(key, keep) => setState({ ...state, dropped: keep ? state.dropped.filter((each) => each !== key) : [...state.dropped, key] })}
          onType={(key, type) => setState({ ...state, types: { ...state.types, [key]: type } })}
        />
      </div>
      <StepFooter
        primary={{
          label: translate('cmsSources.dialog.review'),
          disabled: spec === undefined || busy,
          onClick: () => {
            if (spec === undefined) {
              reportErrorToast(translate('cmsRest.step.needsSample'));
              return;
            }
            const keyValue = state.send === 'none' || state.keyValue === '' ? undefined : state.keyValue.trim();
            const key = keyValue === undefined ? 'saved' : 'typed';
            const editing = props.editing;
            const words = { translate, translateDescribed, projectPath: props.projectPath };
            const ready: ReadyToReview =
              editing === undefined
                ? {
                    request: { kind: 'add-rest', spec, key },
                    collection: spec.collection,
                    add: async (revision) => written(await addRestSource(props.projectPath, spec, revision, keyValue), words),
                  }
                : {
                    request: { kind: 'edit-rest', collection: editing.collection, spec, key },
                    collection: editing.collection,
                    add: async (revision) => written(await editRestSource(props.projectPath, editing.collection, spec, revision, keyValue), words),
                  };
            stashed.set(ready, state);
            props.onReady(ready);
          },
        }}
      />
    </>
  );
}

function restored(props: KindStepProps & { readonly editing?: RestEditing }): RestStepState {
  const previous = props.previous === undefined ? undefined : stashed.get(props.previous);
  if (previous !== undefined) {
    return previous;
  }
  return props.editing === undefined ? START : stateOfSpec(props.editing.connection.spec, { keySaved: props.editing.connection.keySaved });
}

function isHttps(text: string): boolean {
  try {
    parseSourceURL(text);
    return true;
  } catch {
    return false;
  }
}

// The `.env` names in use (never a value), so a new key gets a free name; read once per open step.
function useEnvNames(projectPath: string): readonly string[] | undefined {
  const [names, setNames] = useState<readonly string[] | undefined>(undefined);
  useEffect(() => {
    let current = true;
    void restStart(projectPath).then((result) => {
      if (current) {
        setNames(result.ok ? result.value.envNames : []);
      }
    });
    return () => {
      current = false;
    };
  }, [projectPath]);
  return names;
}

// Edit connection opens on a fresh sample when the key is in `.env` (or none is needed): no extra click.
function useAutoSample(editing: RestEditing | undefined, state: RestStepState, run: (from: RestStepState) => void): void {
  useEffect(() => {
    if (editing !== undefined && state.preview === undefined && (state.send === 'none' || state.keySaved !== undefined)) {
      run(state);
    }
    // Once, when the step opens for an existing source.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one sample per open
  }, []);
}

// An add or edit as the shell takes it; `.env` that Git does not ignore is a warning with the fix one click away.
function written(
  result: RemoteResult<RestWritten>,
  words: { readonly translate: Translator; readonly translateDescribed: DescribedTranslator; readonly projectPath: string },
): RemoteResult<SourceStep> {
  if (!result.ok) {
    return result;
  }
  if (result.value.envIgnore === 'not-ignored') {
    reportActionToast(words.translate('cmsRest.env.notIgnored'), 'warning', [
      {
        label: words.translate('cmsRest.env.ignore'),
        run: async () => {
          const ignored = await ignoreEnvFile(words.projectPath);
          if (ignored.ok) {
            reportActionToast(words.translate('cmsRest.env.ignored'), 'success', []);
          } else {
            reportErrorToast(words.translateDescribed(ignored));
          }
        },
      },
    ]);
  }
  return { ok: true, value: result.value.step };
}
