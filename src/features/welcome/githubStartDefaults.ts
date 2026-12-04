// Start from GitHub's Package manager and Formatter defaults (owner's addition): what the chosen repository already
// uses, labelled "(from this repository)"; Prettier only when it uses no formatter, npm only when nothing names a
// manager. A field the person changed keeps their choice when the repository changes. Pure, so the matrix is tested.
import type { GitHubStartFormatter, GitHubStartInspection, RepositoryFormatter } from '../../../shared/ipc/githubStart';
import { CREATE_FORMATTER_DEFAULT } from '../../../shared/properties/formatting/formatterRegistry';
import { CREATE_PACKAGE_MANAGERS, type PackageManager } from '../../../shared/properties/packageManager';

/** One field's value and whether the person chose it (then a repository's default never replaces it). */
export interface ChosenField<T> {
  readonly value: T;
  readonly touched: boolean;
}

export function managerDefault(inspection: Pick<GitHubStartInspection, 'manager'> | undefined): PackageManager {
  return inspection?.manager ?? 'npm';
}

/** The repository's own formatter (`keep` for one Stacki does not set up, such as dprint), else Prettier. */
export function formatterDefault(inspection: Pick<GitHubStartInspection, 'formatter'> | undefined): GitHubStartFormatter {
  const formatter = inspection?.formatter;
  if (formatter === undefined) {
    return CREATE_FORMATTER_DEFAULT;
  }
  switch (formatter.kind) {
    case 'formatter':
      return formatter.id;
    case 'other':
      return 'keep';
    case 'none':
      return CREATE_FORMATTER_DEFAULT;
    default: {
      const exhaustive: never = formatter;
      return exhaustive;
    }
  }
}

/** The field after a repository's defaults arrive: the default, unless the person already chose. */
export function withDefault<T>(field: ChosenField<T>, detected: T): ChosenField<T> {
  return field.touched ? field : { value: detected, touched: false };
}

/**
 * What main is asked for: the repository's own formatter, chosen as it is, is kept untouched (`keep`); any other
 * choice is set up and swapped in for the repository's (handlers/projectHandlers.ts finishNewSite).
 */
export function formatterForRequest(choice: GitHubStartFormatter, repository: RepositoryFormatter | undefined): GitHubStartFormatter {
  if (repository?.kind === 'formatter') {
    if (repository.id === choice) {
      return 'keep';
    }
  }
  return choice;
}

/** The managers offered: those a new site can be made with, and the repository's own when it is another (Yarn). */
export function managerChoices(repository: PackageManager | undefined): readonly PackageManager[] {
  const offered: PackageManager[] = [...CREATE_PACKAGE_MANAGERS];
  if (repository !== undefined) {
    if (!offered.includes(repository)) {
      offered.push(repository);
    }
  }
  return offered;
}
