// The narrow door between the Secrets screen and astro.config's environment settings: what `env.schema` declares
// for each variable, and "Check secrets on start" (`env.validateSecrets`). The Secrets screen is their one home
// (shared/properties/settingHomes.ts); Desktop reads and writes them through the Config service
// (src/app/shell/desktopEnvSchema.ts). Absent where the host has no astro.config to read (Studio).
import type { EnvSchema, ValidateSecrets } from '../../shared/properties/configOptions/configOptionsContract';

export interface EnvSettings {
  readonly schema: EnvSchema;
  readonly validateSecrets: ValidateSecrets;
  /** Whether "Check secrets on start" may be changed here (the role has Code, the config is written as an object). */
  readonly editable: boolean;
  /** Why it may not, as the switch's tip; undefined when it may. */
  readonly lock: string | undefined;
}

export interface EnvSchemaHost {
  /** What astro.config says now; undefined when it cannot be read (the screen then shows the .env list alone). */
  readonly read: () => Promise<EnvSettings | undefined>;
  /** Writes `env.validateSecrets` as one undo step; true when it was written (failures are toasts). */
  readonly setValidateSecrets: (on: boolean) => Promise<boolean>;
  /** Opens astro.config at `env.schema`, for a schema written as code; undefined where the role has no code. */
  readonly openSchema: (() => void) | undefined;
  /** Calls back when the project's files may have changed elsewhere; returns the way to stop. */
  readonly watch: (changed: () => void) => () => void;
}
