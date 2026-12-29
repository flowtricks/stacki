// What the packages service needs from the app that holds the project, as one port, so the service runs the same
// in Desktop and in tests with stand-ins: the command runner (the package manager and the test build), the guarded
// fetch, this computer's memory of consent and checks, the text port for astro.config (the document actors on
// Desktop), the tools' versions, saved history (git), and the preview's restart.
import type { convertWranglerConfig } from '../cloudflare/convertConfig';
import type { PackageManager } from '../../../shared/properties/packageManager';
import type { PackageFilesState } from '../../../shared/properties/packages/packagesContract';
import type { SafeFetch } from '../../lib/safeFetch/safeFetch';
import type { TextFilePort } from '../changeSteps/textSteps';
import type { CommandRunner } from './packageInstaller';
import type { PackagesMemory } from './packagesMemory';
import type { CliCommand } from './testBuild';

export interface HistoryPort {
  /** Whether these project-relative files hold unsaved changes against saved history; `no-history` without a repository. */
  readonly packageFiles: (root: string, files: readonly string[]) => Promise<PackageFilesState>;
  /** Whether anything in the project is unsaved; undefined when it has no history. */
  readonly unsaved: (root: string) => Promise<boolean | undefined>;
  /** Saves everything as one commit through the app's own commit path; rejects when git refuses. */
  readonly savePoint: (root: string, message: string) => Promise<void>;
}

export interface PackagesHostDeps {
  readonly run: CommandRunner;
  readonly cli: CliCommand;
  readonly fetch: SafeFetch;
  readonly memory: PackagesMemory;
  readonly textPort: (root: string) => TextFilePort;
  readonly nodeVersion: () => Promise<string | undefined>;
  readonly managerVersion: (manager: PackageManager) => Promise<string | undefined>;
  readonly history: HistoryPort;
  /** Asks the project's preview to restart after a kept change (a seam until preview auto-restart lands). */
  readonly restartPreview: (root: string) => void;
  readonly now: () => number;
  readonly homePath: string | undefined;
  /** Makes cloudflare.config.ts with Cloudflare's own tool, unless a test stands in for it. */
  readonly convertCloudflare?: typeof convertWranglerConfig;
}
