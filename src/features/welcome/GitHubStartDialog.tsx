// Start from GitHub (shared/ipc/githubStart.ts): a repository, typed as an address or owner/name or picked from the
// person's own when the app has a GitHub connection, becomes a new site in a new folder. As soon as a repository is
// known its package manager and formatter are read (no download) and become the defaults, "(from this repository)",
// unless the person already chose; only those two fields wait for the answer.
import { useEffect, useRef, useState } from 'react';
import type { GitHubSource, GitHubStartFormatter, GitHubStartInspection, GitHubStartProblem, GitHubStartRepository } from '../../../shared/ipc/githubStart';
import { githubFullName, parseGitHubSource } from '../../../shared/ipc/githubStart';
import { CREATE_FORMATTERS, FORMATTERS } from '../../../shared/properties/formatting/formatterRegistry';
import { packageManagerLabel, type PackageManager } from '../../../shared/properties/packageManager';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeInline } from '../../ui/CodeBlock';
import Dropdown from '../../ui/Dropdown';
import InfoHint from '../../ui/InfoHint';
import { FolderIcon } from '../../ui/Icons';
import Popup from '../../ui/Popup';
import { FormatterLogo, PackageManagerLogo } from '../../ui/brandLogos/toolLogos';
import { reportErrorToast } from '../../ui/errorNotices';
import { createFromGitHub, inspectGitHubRepository, readGitHubConnection, readGitHubRepositories } from './githubStartBridge';
import { formatterDefault, formatterForRequest, managerChoices, managerDefault, withDefault, type ChosenField } from './githubStartDefaults';
import { chooseStarterParent } from './welcomeBridge';
import { CreateLog, useCreateLog } from './WelcomeWizards';

const KEEP: GitHubStartFormatter = 'keep';
const NAME_PATTERN = /^(?!-)[A-Za-z0-9._-]+$/;
/** Typing pauses this long before the repository is read. */
const INSPECT_DELAY_MS = 400;

type Translate = ReturnType<typeof useTranslate>;

type Inspection =
  | { readonly kind: 'none' }
  | { readonly kind: 'reading'; readonly key: string }
  | { readonly kind: 'read'; readonly key: string; readonly value: GitHubStartInspection }
  | { readonly kind: 'refused'; readonly key: string };

export default function GitHubStartDialog(props: {
  readonly parentPath: string;
  readonly onClose: () => void;
  readonly onDone: (projectPath: string) => void;
}) {
  const translate = useTranslate();
  const [parentPath, setParentPath] = useState(props.parentPath);
  const [repository, setRepository] = useState('');
  const [branch, setBranch] = useState('');
  const [name, setName] = useState<ChosenField<string>>({ value: '', touched: false });
  const [manager, setManager] = useState<ChosenField<PackageManager>>({ value: 'npm', touched: false });
  const [formatter, setFormatter] = useState<ChosenField<GitHubStartFormatter>>({ value: 'prettier', touched: false });
  const [keepHistory, setKeepHistory] = useState(false);
  const [running, setRunning] = useState(false);
  const log = useCreateLog();
  const github = useGitHubConnection();
  const branchChosen = branch.trim();
  const typed = parseGitHubSource(repository);
  // The Branch field, when filled, names the branch; else the one an address names; else the default branch.
  const source: GitHubSource | undefined = typed === undefined ? undefined : { ...typed, branch: branchChosen.length > 0 ? branchChosen : typed.branch };
  const inspection = useInspection(source, translate, (read, chosenName) => {
    setManager((field) => withDefault(field, managerDefault(read)));
    setFormatter((field) => withDefault(field, formatterDefault(read)));
    setName((field) => withDefault(field, chosenName));
  });
  const detecting = inspection.kind === 'reading';
  const read = inspection.kind === 'read' ? inspection.value : undefined;
  const nameValid = NAME_PATTERN.test(name.value.trim());
  const ready = source !== undefined && nameValid && !running && !detecting && inspection.kind !== 'refused';

  const submit = async (): Promise<void> => {
    if (!ready) {
      return;
    }
    setRunning(true);
    log.clear();
    const result = await createFromGitHub({
      source,
      parentPath,
      name: name.value.trim(),
      packageManager: manager.value,
      formatter: formatterForRequest(formatter.value, read?.formatter),
      keepHistory,
    });
    if (!result.ok) {
      reportErrorToast(result.error);
    } else if (!result.value.ok) {
      reportErrorToast(problemMessage(result.value.error, translate));
    } else {
      props.onDone(result.value.value.projectPath);
      return;
    }
    setRunning(false);
  };
  const chooseLocation = async (): Promise<void> => {
    const result = await chooseStarterParent();
    if (!result.ok) {
      reportErrorToast(result.error);
    } else if (!result.value.canceled) {
      setParentPath(result.value.parentPath);
    }
  };
  return (
    <Popup className="modal new-project-modal github-start-modal" onClose={props.onClose} dismissible={!running} label={translate('welcome.github.title')}>
      {({ close }) => (
        <>
          <div className="modal-header">{translate('welcome.github.title')}</div>
          <div className="modal-body">
            <RepositoryField
              value={repository}
              disabled={running}
              repositories={github.repositories}
              connected={github.connected}
              change={(next) => {
                setRepository(next);
              }}
            />
            <label className="starter-field">
              <span>{translate('welcome.github.branch')}</span>
              <input
                value={branch}
                spellCheck={false}
                disabled={running}
                maxLength={255}
                placeholder={read?.defaultBranch ?? translate('welcome.github.branchDefault')}
                onChange={(event) => setBranch(event.currentTarget.value)}
              />
            </label>
            <label className="starter-field">
              <span>{translate('welcome.siteName')}</span>
              <input
                value={name.value}
                spellCheck={false}
                disabled={running}
                maxLength={255}
                aria-invalid={name.value.length > 0 && !nameValid ? true : undefined}
                onChange={(event) => setName({ value: event.currentTarget.value, touched: true })}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    void submit();
                  }
                }}
              />
            </label>
            <div className="starter-field">
              <span>{translate('welcome.github.location')}</span>
              <div className="astro-copy-location" data-tooltip={`${parentPath}/${name.value.trim()}`}>
                <FolderIcon size={12} />
                <CodeInline language="shell" text={parentPath} />
                <button type="button" className="ghost" disabled={running} onClick={() => void chooseLocation()}>
                  {translate('welcome.copy.choose')}
                </button>
              </div>
            </div>
            <ManagerField
              field={manager}
              repository={read?.manager}
              detecting={detecting}
              disabled={running}
              change={(value) => setManager({ value, touched: true })}
            />
            <FormatterChoiceField
              field={formatter}
              inspection={read}
              detecting={detecting}
              disabled={running}
              change={(value) => setFormatter({ value, touched: true })}
            />
            <label className="check-row" data-tooltip={translate('welcome.github.keepHistoryHint')}>
              <input type="checkbox" checked={keepHistory} disabled={running} onChange={(event) => setKeepHistory(event.currentTarget.checked)} />
              {translate('welcome.github.keepHistory')}
            </label>
            {source !== undefined && !running && <div className="starter-note">{translate('welcome.github.note', { repository: githubFullName(source) })}</div>}
            {(running || log.text) && <CreateLog log={log.text} running={running} elementRef={log.elementRef} />}
          </div>
          <div className="modal-footer">
            <button onClick={close} disabled={running}>
              {translate('ui.cancel')}
            </button>
            <button className="primary" aria-busy={running ? true : undefined} disabled={!ready} onClick={() => void submit()}>
              {running ? translate('welcome.creating') : translate('welcome.github.submit')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}

function useGitHubConnection(): { readonly connected: boolean | undefined; readonly repositories: readonly GitHubStartRepository[] } {
  const [connected, setConnected] = useState<boolean | undefined>(undefined);
  const [repositories, setRepositories] = useState<readonly GitHubStartRepository[]>([]);
  useEffect(() => {
    let active = true;
    void readGitHubConnection().then(async (status) => {
      if (!active) {
        return;
      }
      const isConnected = status.ok && status.value.connected;
      setConnected(isConnected);
      if (!isConnected) {
        return;
      }
      const listed = await readGitHubRepositories();
      if (active && listed.ok) {
        // Templates first: an agency's starting points.
        setRepositories([...listed.value].sort((left, right) => Number(right.isTemplate) - Number(left.isTemplate)));
      }
    });
    return () => {
      active = false;
    };
  }, []);
  return { connected, repositories };
}

// Reads the repository once typing pauses; a reply for a repository no longer in the field is dropped.
function useInspection(source: GitHubSource | undefined, translate: Translate, onRead: (inspection: GitHubStartInspection, name: string) => void): Inspection {
  const [inspection, setInspection] = useState<Inspection>({ kind: 'none' });
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;
  // The effect runs per repository and branch (the key), and reads the source the key was made from.
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const key = source === undefined ? '' : `${githubFullName(source)}#${source.branch ?? ''}`;
  useEffect(() => {
    const source = sourceRef.current;
    if (source === undefined) {
      setInspection({ kind: 'none' });
      return undefined;
    }
    let active = true;
    setInspection({ kind: 'reading', key });
    const timer = setTimeout(() => {
      void inspectGitHubRepository(source).then((result) => {
        if (!active) {
          return;
        }
        if (!result.ok) {
          reportErrorToast(result.error);
          setInspection({ kind: 'refused', key });
        } else if (!result.value.ok) {
          reportErrorToast(problemMessage(result.value.error, translate));
          setInspection({ kind: 'refused', key });
        } else {
          setInspection({ kind: 'read', key, value: result.value.value });
          onReadRef.current(result.value.value, source.name);
        }
      });
    }, INSPECT_DELAY_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [key, translate]);
  return inspection;
}

function RepositoryField(props: {
  readonly value: string;
  readonly disabled: boolean;
  readonly connected: boolean | undefined;
  readonly repositories: readonly GitHubStartRepository[];
  readonly change: (value: string) => void;
}) {
  const translate = useTranslate();
  const listed = props.repositories.map((repository) => ({
    value: repository.fullName,
    label: repository.fullName,
    ...(repository.isTemplate ? { hint: translate('welcome.github.template') } : repository.isPrivate ? { hint: translate('welcome.github.private') } : {}),
  }));
  return (
    <div className="starter-field">
      <span>
        {translate('welcome.github.repository')}
        {/* Not connected: how to reach a private repository is a tip beside the label, not a line under the form. */}
        {props.connected === false && <InfoHint text={translate('welcome.github.notConnected')} />}
      </span>
      <input
        autoFocus
        aria-label={translate('welcome.github.repository')}
        placeholder={translate('welcome.github.repositoryPlaceholder')}
        maxLength={400}
        spellCheck={false}
        value={props.value}
        disabled={props.disabled}
        aria-invalid={props.value.trim().length > 0 && parseGitHubSource(props.value) === undefined ? true : undefined}
        onChange={(event) => props.change(event.currentTarget.value)}
      />
      {props.connected === true && listed.length > 0 && (
        <Dropdown
          ariaLabel={translate('welcome.github.yourRepositories')}
          value={listed.some((option) => option.value === props.value) ? props.value : ''}
          options={listed}
          disabled={props.disabled}
          searchable
          livePreview={false}
          searchPlaceholder={translate('welcome.github.search')}
          placeholder={translate('welcome.github.yourRepositories')}
          onChange={props.change}
        />
      )}
    </div>
  );
}

function ManagerField(props: {
  readonly field: ChosenField<PackageManager>;
  readonly repository: PackageManager | undefined;
  readonly detecting: boolean;
  readonly disabled: boolean;
  readonly change: (manager: PackageManager) => void;
}) {
  const translate = useTranslate();
  return (
    <div className="starter-field" aria-busy={props.detecting ? true : undefined}>
      <span>{translate('welcome.packageManager')}</span>
      <Dropdown
        ariaLabel={translate('welcome.packageManager')}
        value={props.field.value}
        disabled={props.disabled || props.detecting}
        livePreview={false}
        options={managerChoices(props.repository).map((manager) => ({
          value: manager,
          label:
            manager === props.repository ? translate('welcome.github.fromRepository', { name: packageManagerLabel(manager) }) : packageManagerLabel(manager),
          icon: <PackageManagerLogo manager={manager} />,
        }))}
        onChange={props.change}
      />
    </div>
  );
}

function FormatterChoiceField(props: {
  readonly field: ChosenField<GitHubStartFormatter>;
  readonly inspection: GitHubStartInspection | undefined;
  readonly detecting: boolean;
  readonly disabled: boolean;
  readonly change: (formatter: GitHubStartFormatter) => void;
}) {
  const translate = useTranslate();
  const repository = props.inspection?.formatter;
  const offered = CREATE_FORMATTERS.map((formatter) => {
    const label = formatter === 'none' ? translate('formatting.choice.none') : FORMATTERS[formatter].label;
    const own = repository?.kind === 'formatter' && repository.id === formatter;
    const value: GitHubStartFormatter = formatter;
    return {
      value,
      label: own ? translate('welcome.github.fromRepository', { name: label }) : label,
      icon: <FormatterLogo formatter={formatter} />,
    };
  });
  // A formatter Stacki does not set up (dprint, deno fmt) is offered as itself, kept as the repository has it.
  const kept =
    repository?.kind === 'other' ? [{ value: KEEP, label: translate('welcome.github.fromRepository', { name: repository.name }), icon: undefined }] : [];
  return (
    <div className="starter-field" aria-busy={props.detecting ? true : undefined}>
      <span>{translate('formatting.create.label')}</span>
      <Dropdown
        ariaLabel={translate('formatting.create.label')}
        value={props.field.value}
        disabled={props.disabled || props.detecting}
        livePreview={false}
        options={[...kept, ...offered]}
        onChange={props.change}
      />
    </div>
  );
}

export function problemMessage(problem: GitHubStartProblem, translate: Translate): string {
  switch (problem.code) {
    case 'not-found':
      return translate('welcome.github.failure.notFound');
    case 'private-needs-connection':
      return translate('welcome.github.failure.private');
    case 'offline':
      return translate('welcome.github.failure.offline');
    case 'rate-limited':
      return translate('welcome.github.failure.rateLimited');
    case 'branch-missing':
      return translate('welcome.github.failure.branchMissing', { branch: problem.detail });
    case 'target-exists':
      return translate('welcome.github.failure.target', { detail: problem.detail });
    case 'failed':
      return translate('welcome.github.failure.failed', { detail: problem.detail });
    default: {
      const exhaustive: never = problem.code;
      return exhaustive;
    }
  }
}
