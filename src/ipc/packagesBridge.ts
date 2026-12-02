// Desktop's door for the Packages screen: each request is checked before it leaves and each reply parsed before use.
import { parseIpcPayload } from '../../shared/ipc/ipcPayloads';
import {
  parseJobStarted,
  parseJobStatus,
  parsePackageDetails,
  parsePackageFlags,
  parsePackagesPlan,
  parsePackagesResult,
  parsePackagesState,
  parseSearchHits,
} from '../../shared/properties/packages/packagesReplies';
import type { PackagesAccess, PackagesHost, PackagesUndo } from '../lib/packagesHost';
import { onWindowReturn } from '../lib/windowReturn';

export function desktopPackagesHost(options: {
  readonly projectPath: string;
  readonly access: PackagesAccess;
  readonly record: (step: PackagesUndo) => void;
  readonly openFile: ((file: string) => void) | undefined;
  readonly openFonts: (() => void) | undefined;
}): PackagesHost {
  const { projectPath } = options;
  return {
    project: projectPath,
    access: options.access,
    record: options.record,
    openFile: options.openFile,
    openFonts: options.openFonts,
    read: async () => parsePackagesResult(await window.avb.readPackages(parseIpcPayload('packages:read', { projectPath })), parsePackagesState),
    consent: async (request) =>
      parsePackagesResult(await window.avb.consentPackages(parseIpcPayload('packages:consent', { projectPath, request })), parsePackagesState),
    check: async () => parsePackagesResult(await window.avb.checkPackages(parseIpcPayload('packages:check', { projectPath })), parsePackagesState),
    search: async (text) =>
      parsePackagesResult(await window.avb.searchPackages(parseIpcPayload('packages:search', { projectPath, request: { text } })), parseSearchHits),
    flags: async (names) =>
      parsePackagesResult(await window.avb.packageFlags(parseIpcPayload('packages:flags', { projectPath, request: { names } })), parsePackageFlags),
    details: async (name) =>
      parsePackagesResult(await window.avb.packageDetails(parseIpcPayload('packages:details', { projectPath, request: { name } })), parsePackageDetails),
    plan: async (request) =>
      parsePackagesResult(await window.avb.planPackageChange(parseIpcPayload('packages:plan', { projectPath, request })), parsePackagesPlan),
    start: async (request) =>
      parsePackagesResult(await window.avb.startPackageChange(parseIpcPayload('packages:start', { projectPath, request })), parseJobStarted),
    job: async () => parsePackagesResult(await window.avb.packageJob(parseIpcPayload('packages:job', { projectPath })), parseJobStatus),
    cancel: async () =>
      parsePackagesResult(await window.avb.cancelPackageChange(parseIpcPayload('packages:cancel', { projectPath })), () => ({ cancelled: true }) as const),
    // Files edited outside the app (a terminal's npm install) show when its window is focused again.
    watch: onWindowReturn,
  };
}
