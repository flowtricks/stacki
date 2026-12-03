// The MCP view's header, in the shape of the other redesigned Settings screens (Robots, Site, Packages): the file the
// view reads and writes, named by the same file chip as the Robots and Sitemap headers (src/ui/FileChip.tsx), and the
// `{}` switch at the end of the row. The chip opens `.mcp.json` in the code window when the host can, and its copy
// button puts the name on the clipboard; its tip is the one help affordance on the header, so no (i) mark sits beside it. The switch is the same 26px `{}` button
// with the same purple "on" fill as the Robots, Sitemap and Site headers (`.seo-code-toggle`), and its tip names what
// pressing it shows next: "Show code" from the servers, "Show servers" from the code.
import { assert } from '../../../shared/core/assert';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { FileChip } from '../../ui/FileChip';
import { BracesIcon } from '../../ui/Icons';
import '../../ui/seo/seo.css';

/** The file every MCP change goes to, relative to the project, as the Files panel names it. */
export const MCP_FILE = '.mcp.json';

export interface McpHeaderProps {
  /** The code view is showing (the switch is pressed). */
  readonly code: boolean;
  readonly onToggleCode: () => void;
  /** Opens `.mcp.json` in the code window; undefined where the host has none or the role may not open code. */
  readonly onOpenFile: (() => void) | undefined;
}

export function McpHeader({ code, onToggleCode, onOpenFile }: McpHeaderProps) {
  const translate = useTranslate();
  const tip = translate('settings.mcp.file.tip');
  assert(tip.length > 0, 'McpHeader: the file tip is not empty');
  return (
    <div className="seo-head mcp-head" data-mcp-head="">
      <div className="seo-head-row">
        <div className="seo-heading">
          <FileChip file={{ path: MCP_FILE, tip, onOpen: onOpenFile }} />
        </div>
        <button
          type="button"
          className={code ? 'seo-code-toggle on' : 'seo-code-toggle'}
          aria-pressed={code}
          aria-label={translate('settings.mcp.code.show')}
          data-tooltip={translate(code ? 'settings.mcp.code.hide' : 'settings.mcp.code.show')}
          data-mcp-code-toggle=""
          onClick={onToggleCode}
        >
          <BracesIcon size={13} />
        </button>
      </div>
    </div>
  );
}
