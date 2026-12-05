// The Git panel's optional commit type: a type picker under the message, a
// scope field and a breaking switch on their own row once a type is picked, and
// the subject the commit will carry. With no type (the default) nothing is added
// to what the person types, and the preview stays hidden because it would only
// repeat it. A type describes one commit, so a successful commit sets it back to
// none, like the message, scope and breaking mark.
import { useState } from 'react';
import Dropdown, { type DropdownOption } from '../../ui/Dropdown';
import { SwitchRow } from '../../ui/Switch';
import { CodeInline } from '../../ui/CodeBlock';
import { ErrorToast } from '../../ui/ErrorToast';
import { useSettledMessage } from '../../ui/useSettledMessage';
import { assert } from '../../../shared/core/assert';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { MessageKey, Translator } from '../../lib/i18n/localeContext';
import { ENGLISH_TRANSLATE } from '../../../shared/properties/i18n/englishTranslator';
import {
  COMMIT_CONVENTION_NONE,
  COMMIT_SCOPE_LENGTH_MAX,
  COMMIT_TYPE_DESCRIPTIONS,
  COMMIT_TYPES,
  parseCommitScope,
  type CommitConvention,
  type CommitTypeName,
} from './commitType';
import { commitTypeProjectKey, loadCommitType, saveCommitType } from './commitTypePreference';

const NO_TYPE = 'none';

// Words people search for that the one-line descriptions leave out, so "bug"
// finds fix and "css" finds style.
const COMMIT_TYPE_KEYWORDS = {
  feat: 'add new page section component',
  fix: 'bug broken repair',
  content: 'text copy words image photo data cms',
  style: 'css design colour color layout spacing font',
  refactor: 'cleanup reorganise reorganize tidy',
  perf: 'performance speed slow fast size',
  docs: 'readme documentation',
  chore: 'maintenance housekeeping',
  build: 'dependency dependencies package npm astro config',
  ci: 'github actions workflow pipeline deploy',
  test: 'tests testing spec',
  revert: 'undo rollback',
} as const satisfies Record<CommitTypeName, string>;
type CommitTypeChoice = CommitTypeName | typeof NO_TYPE;

// The type names (`feat`, `fix`) are the words written into commit history, so they are never translated; only the one-line description is.
const COMMIT_TYPE_DESCRIPTION_KEYS = {
  feat: 'git.type.description.feat',
  fix: 'git.type.description.fix',
  content: 'git.type.description.content',
  style: 'git.type.description.style',
  refactor: 'git.type.description.refactor',
  perf: 'git.type.description.perf',
  docs: 'git.type.description.docs',
  chore: 'git.type.description.chore',
  build: 'git.type.description.build',
  ci: 'git.type.description.ci',
  test: 'git.type.description.test',
  revert: 'git.type.description.revert',
} as const satisfies Record<CommitTypeName, MessageKey>;

function typeOptions(translate: Translator): readonly DropdownOption<CommitTypeChoice>[] {
  return [
    // Pinned, so a search that matches no type still leaves the way back to none.
    { value: NO_TYPE, label: translate('git.type.none'), description: translate('git.type.noneDescription'), dim: true, pinned: true },
    ...COMMIT_TYPES.map((type) => ({
      value: type,
      label: type,
      description: translate(COMMIT_TYPE_DESCRIPTION_KEYS[type]),
      // The English description and keywords stay searchable in every language, since people type the words the commit convention uses.
      keywords: `${translate(COMMIT_TYPE_DESCRIPTION_KEYS[type])} ${COMMIT_TYPE_DESCRIPTIONS[type]} ${COMMIT_TYPE_KEYWORDS[type]}`,
    })),
  ];
}

/** The person's choice, parsed: the convention to build with, or the reason the scope can't be used. */
export type CommitTypeState = { readonly kind: 'ready'; readonly convention: CommitConvention } | { readonly kind: 'invalid'; readonly error: string };

export interface CommitTypeControl {
  readonly type: CommitTypeName | undefined;
  readonly scopeText: string;
  readonly breaking: boolean;
  readonly state: CommitTypeState;
  readonly setType: (type: CommitTypeName | undefined) => void;
  readonly setScopeText: (text: string) => void;
  readonly setBreaking: (breaking: boolean) => void;
  /** After a successful commit: the type, scope and breaking mark described that commit, so the next one starts with none. */
  readonly resetForNextCommit: () => void;
}

/** The commit type for one project, starting from a type picked there and not yet committed. */
export function useCommitType(project: { readonly path: string; readonly name: string }): CommitTypeControl {
  const translate = useTranslate();
  const projectKey = commitTypeProjectKey(project);
  const [choice, setChoice] = useState(() => ({ projectKey, type: loadCommitType(projectKey) }));
  const [scopeText, setScopeText] = useState('');
  const [breaking, setBreaking] = useState(false);
  // Another project's choice is never carried over: the stored one is read again.
  const type = choice.projectKey === projectKey ? choice.type : loadCommitType(projectKey);
  if (choice.projectKey !== projectKey) {
    setChoice({ projectKey, type });
  }
  const setType = (next: CommitTypeName | undefined): void => {
    setChoice({ projectKey, type: next });
    saveCommitType(projectKey, next);
    if (next === undefined) {
      setScopeText('');
      setBreaking(false);
    }
  };
  return {
    type,
    scopeText,
    breaking,
    state: commitTypeState({ type, scopeText, breaking }, translate),
    setType,
    setScopeText,
    setBreaking,
    // The stored choice is cleared too, so reopening the panel does not bring back the type that was just used.
    resetForNextCommit: () => setType(undefined),
  };
}

/** The parsed choice. The scope is checked here, where it is typed, so a bad one is said before Commit. */
export function commitTypeState(
  {
    type,
    scopeText,
    breaking,
  }: {
    readonly type: CommitTypeName | undefined;
    readonly scopeText: string;
    readonly breaking: boolean;
  },
  translate: Translator = ENGLISH_TRANSLATE,
): CommitTypeState {
  if (type === undefined) {
    return { kind: 'ready', convention: COMMIT_CONVENTION_NONE };
  }
  const scope = parseCommitScope(scopeText, translate);
  if (scope.ok) {
    return { kind: 'ready', convention: { kind: 'typed', type, scope: scope.value, breaking } };
  }
  return { kind: 'invalid', error: scope.error };
}

/**
 * The convention a commit made away from the panel's fields uses (the branch
 * switch dialog's "Commit first"). A scope still being fixed is left out
 * rather than blocking the switch; the dialog previews the subject, so what is
 * committed is still shown before it happens.
 */
export function commitTypeConvention(control: Pick<CommitTypeControl, 'type' | 'state' | 'breaking'>): CommitConvention {
  if (control.state.kind === 'ready') {
    return control.state.convention;
  }
  assert(control.type !== undefined, 'Commit type: only a typed choice has a scope to reject');
  return { kind: 'typed', type: control.type, scope: undefined, breaking: control.breaking };
}

export function CommitTypeSelect({ control, disabled }: { readonly control: CommitTypeControl; readonly disabled: boolean }) {
  const translate = useTranslate();
  return (
    <Dropdown<CommitTypeChoice>
      className="git-commit-type"
      ariaLabel={translate('git.type.label')}
      disabled={disabled}
      value={control.type ?? NO_TYPE}
      options={typeOptions(translate)}
      optionLayout="stacked"
      menuWidthMin={240}
      searchable={true}
      searchPlaceholder={translate('git.type.search')}
      livePreview={false}
      onChange={(value) => control.setType(value === NO_TYPE ? undefined : value)}
    />
  );
}

/**
 * The scope and breaking switch, on their own row under the type, shown only
 * once a type is picked: neither means anything without one, so the default
 * form stays a single compact row. The row of its own gives the scope the
 * panel's full width, which the narrow panel cannot spare beside the picker.
 */
export function CommitTypeDetails({ control, disabled }: { readonly control: CommitTypeControl; readonly disabled: boolean }) {
  const translate = useTranslate();
  if (control.type === undefined) {
    return undefined;
  }
  const invalid = control.state.kind === 'invalid';
  return (
    <div className="git-commit-details-row">
      <input
        className="git-commit-scope"
        placeholder={translate('git.type.scopePlaceholder')}
        aria-label={translate('git.type.scopeLabel')}
        aria-invalid={invalid ? true : undefined}
        maxLength={COMMIT_SCOPE_LENGTH_MAX + 1}
        disabled={disabled}
        value={control.scopeText}
        onChange={(event) => control.setScopeText(event.target.value)}
      />
      <span className="git-commit-breaking" data-tooltip={translate('git.type.breakingHint')}>
        <SwitchRow
          label={translate('git.type.breaking')}
          checked={control.breaking}
          disabled={disabled}
          onToggle={() => control.setBreaking(!control.breaking)}
        />
      </span>
    </div>
  );
}

// A pause long enough to mean the scope is finished, so a half-typed one is not reported.
const SCOPE_SETTLE_MS = 900;

/** Why the typed scope can't be used, said once as a toast rather than a row under the field. */
export function CommitTypeScopeError({ control }: { readonly control: CommitTypeControl }) {
  // The scope field wears the error look while it is wrong (CommitTypeDetails); the words wait until typing rests.
  const settled = useSettledMessage(control.state.kind === 'invalid' ? control.state.error : undefined, SCOPE_SETTLE_MS);
  return <ErrorToast message={settled} />;
}

/** The subject the commit will carry, dim and monospaced. Hidden with no type: it would only echo the field. */
export function CommitSubjectPreview({ subject, convention }: { readonly subject: string | undefined; readonly convention: CommitConvention | undefined }) {
  if (subject === undefined || convention === undefined || convention.kind === 'none') {
    return undefined;
  }
  assert(subject.length > 0, 'Commit preview: a subject is never empty');
  return <CodeInline className="git-commit-preview" text={subject} language="commit" />;
}
