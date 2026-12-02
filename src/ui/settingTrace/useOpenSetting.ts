// "Open as code" for a setting that shows no trace of its own (a read-only fact, a section of rules): asks where
// the setting is written and opens the file there, its lines banded. Where the app gives no trace (Studio, a role
// without Code), or the setting is not written, the screen's own way to the file runs instead.
import { useContext } from 'react';
import { assert } from '../../../shared/core/assert';
import type { TracePath } from '../../../shared/properties/settingTrace/settingTraceContract';
import { SettingTraceContext } from '../../lib/settingTraceHost';

export function useOpenSetting(): (path: TracePath, fallback: () => void) => void {
  const host = useContext(SettingTraceContext);
  return (path, fallback) => {
    assert(path.length > 0, 'A setting is named by its path');
    if (host === undefined) {
      fallback();
      return;
    }
    void host.trace(path).then((reply) => {
      if (!reply.ok || reply.value.span === undefined) {
        fallback();
        return;
      }
      const { span } = reply.value;
      assert(span.lineLast >= span.line, 'A span ends on or after its first line');
      host.open(span.file, { line: span.line, lineLast: span.lineLast });
    });
  };
}
