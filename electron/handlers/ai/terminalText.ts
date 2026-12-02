// What a pseudo-terminal printed, as text a person or a reader can use: the escape codes taken out.
//
// The output arrives in chunks that can end inside an escape sequence, so callers strip the whole text they hold, not
// each chunk. A sequence still open at the very end (its terminator has not arrived yet) is taken out too: left in,
// the plain-text rule would remove only its first two characters and keep the rest as if it were printed words, and
// an OSC 8 link cut there reads as a shorter address than the one being printed.

/** The escape sequences of a whole, finished text. */
const SEQUENCES = /\x1b\][^\x07]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[@-Z\\-_]/g;

/** One sequence whose terminator has not arrived: an OSC (links, titles) or a CSI (colours), at the very end. */
const OPEN_SEQUENCE_AT_END = /\x1b(?:\][^\x07\x1b]*\x1b?|\[[0-?]*[ -/]*)?$/;

export function stripTerminalCodes(text: string): string {
  const stripped = text.replace(OPEN_SEQUENCE_AT_END, '').replace(SEQUENCES, '');
  return stripped;
}
