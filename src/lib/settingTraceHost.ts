// The narrow door between a settings row written as code and whoever holds the project: Electron on Desktop
// (src/ipc/settingTraceBridge.ts). Given by the app around Settings, so every screen's "Set in code" row (Site,
// Config, Redirects) traces the same way without each screen's own host knowing about it. Absent where the host
// has no code window or the role has no Code permission: the rows then open the file as they always did.
import { createContext } from 'react';
import type {
  LiteralChanged,
  LiteralEditRequest,
  LiteralPlan,
  SettingTrace,
  TracePath,
  TraceResult,
  TraceRevertRequest,
} from '../../shared/properties/settingTrace/settingTraceContract';
import type { CodeReveal } from './codeReveal';

export interface SettingTraceUndo {
  /** The step's name, as the app's undo shows it. */
  readonly label: string;
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
}

export interface SettingTraceHost {
  readonly trace: (path: TracePath) => Promise<TraceResult<SettingTrace>>;
  readonly preview: (request: LiteralEditRequest) => Promise<TraceResult<LiteralPlan>>;
  readonly change: (request: LiteralEditRequest) => Promise<TraceResult<LiteralChanged>>;
  readonly revert: (request: TraceRevertRequest) => Promise<TraceResult<LiteralChanged>>;
  /** Opens a project file in the code window, scrolled to and banding the lines when given. */
  readonly open: (file: string, at: CodeReveal | undefined) => void;
  /** Hands the app an undo step for a literal that was changed. */
  readonly record: (step: SettingTraceUndo) => void;
  /** Says a change was saved, as a toast. */
  readonly notify: (message: string) => void;
  /** Calls back when the project's files may have changed elsewhere; returns the way to stop. */
  readonly watch: (changed: () => void) => () => void;
}

export const SettingTraceContext = createContext<SettingTraceHost | undefined>(undefined);

/**
 * What the screen around a row last read (its revision): a new one traces the row again, since the config, or a
 * file it imports, may have changed under it.
 */
export const SettingTraceStamp = createContext<string>('');
