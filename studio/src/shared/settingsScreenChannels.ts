// Stands in for shared/ipc/settingsScreenChannels.ts (scripts/shared-source.json, `modules`): the channels of Desktop's
// Fonts, Redirects, Config and Packages screens. Studio has none of them, so it has none of their channels either, and
// the catalogs their parsers read stay out of its release. Shared code that calls one of them fails Studio's type check.

export const SETTINGS_SCREEN_PAYLOADS = {} as const;

export type SettingsScreenMethods = Readonly<Record<never, never>>;
