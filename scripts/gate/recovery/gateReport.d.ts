export declare const GATE_REPORT_SCHEMA = 'stacki-gate-report/1';
export declare const GATE_REPORT_LIMITS: {
  /** Command names and their arithmetic. The gate runs about 1600 suites. */
  readonly stagesMax: 4000;
  /** Failures kept in full; the rest are counted in the summary. */
  readonly failuresMax: 200;
  /** Lines of a failed command's output kept as its tail. */
  readonly outputLinesMax: 200;
  /** Characters of a failed command's output kept as its tail. */
  readonly outputCharsMax: 8000;
  /** Characters in a command's name or reproduction line. */
  readonly textCharsMax: 2000;
  /** Bytes of report.json; a reader refuses a larger report. */
  readonly reportBytesMax: 4000000;
};
export declare const GATE_STAGE_STATUSES: readonly ['passed', 'failed', 'skipped'];
export type GateStageStatus = (typeof GATE_STAGE_STATUSES)[number];
export interface GateStage {
  readonly name: string;
  readonly status: GateStageStatus;
  readonly durationMs: number;
  /** The exact command that reproduces the stage. */
  readonly command: string;
}
export interface GateFailure {
  readonly name: string;
  readonly outputTail: string;
  readonly command: string;
}
export interface GateReport {
  readonly schema: typeof GATE_REPORT_SCHEMA;
  readonly tree: string;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly builds: readonly GateStage[];
  readonly checks: readonly GateStage[];
  readonly suites: readonly GateStage[];
  readonly failures: readonly GateFailure[];
  readonly summary: string;
}
export type GateReportInput = Omit<GateReport, 'schema'>;
export type GateReportOutcome =
  | {
      readonly kind: 'parsed';
      readonly report: GateReport;
    }
  | {
      readonly kind: 'invalid';
      readonly problems: readonly string[];
    };
/** The last `outputLinesMax` lines of a failed command, bounded in characters too. */
export declare function outputTail(output: string): string;
export declare function buildGateReport(input: GateReportInput): GateReport;
export declare function serializeGateReport(report: GateReport): string;
export declare function parseGateReportText(text: string): GateReportOutcome;
export declare function parseGateReport(input: unknown): GateReportOutcome;
