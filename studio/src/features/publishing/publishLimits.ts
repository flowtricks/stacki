import { PLATFORM_LIMITS } from '../../../vendor/stacki/shared/core/limits';

// Git objects avoid a second checkout. Builds need room for source, output and dependencies.
// The byte budgets are the container's disk and GitHub's 100 MiB file limit. There is no
// limit on how many files or folders a project has, or how deep they are.
export const STUDIO_PUBLISH_LIMITS = {
  sourceBytesMax: 8 * 1024 ** 3,
  hostingBytesMax: 2 * 1024 ** 3,
  fileBytesMax: 100 * 1024 ** 2,
  diskReserveBytes: 1024 ** 3,
  commandTimeoutMs: 600_000,
  commandOutputBytesMax: PLATFORM_LIMITS.stringUnitsMax,
} as const;
