// The MCP view's header, in the shape of the other redesigned Settings screens (Robots, Site, Packages): the file the
// view reads and writes, named as code on a quiet fill, and the `{}` switch at the end of the row. The file chip opens
// `.mcp.json` in the code window when the host can, and the copy button beside it puts the name on the clipboard; its
// tip is the one help affordance on the header, so no (i) mark sits beside it. The switch is the same 26px `{}` button
// with the same purple "on" fill as the Robots, Sitemap and Site headers (`.seo-code-toggle`), and its tip names what
// pressing it shows next: "Show code" from the servers, "Show servers" from the code.
import { assert } from '../../../shared/core/assert';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeInline } from '../../ui/CodeBlock';
import { BracesIcon, CheckIcon, CopyIcon, FileIcon } from '../../ui/Icons';
import TipAnchor from '../../ui/TipAnchor';
import { useCopy } from '../../ui/copyText';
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
  const copy = useCopy();
  const tip = translate('settings.mcp.file.tip');
  assert(tip.length > 0, 'McpHeader: the file tip is not empty');
  const name = (
    <>
      <FileIcon size={12} />
      <CodeInline text={MCP_FILE} filename={MCP_FILE} className="mcp-file-path" />
    </>
  );
  const copyLabel = translate(copy.state === 'copied' ? 'settings.mcp.file.copied' : 'settings.mcp.file.copy');
  return (
    <div className="seo-head mcp-head" data-mcp-head="">
      <div className="seo-head-row">
        <div className="seo-heading">
          <span className="mcp-file" data-mcp-file={MCP_FILE}>
            <TipAnchor text={tip} className="mcp-file-tip">
              {onOpenFile === undefined ? (
                <span className="mcp-file-name" tabIndex={0}>
                  {name}
                </span>
              ) : (
                <button
                  type="button"
                  className="mcp-file-name"
                  aria-label={translate('settings.mcp.file.open', { file: MCP_FILE })}
                  data-mcp-file-open=""
                  onClick={onOpenFile}
                >
                  {name}
                </button>
              )}
            </TipAnchor>
            <button type="button" className="mcp-file-copy" aria-label={copyLabel} title={copyLabel} onClick={() => copy.copy(MCP_FILE)}>
              {copy.state === 'copied' ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
            </button>
          </span>
        </div>
        <button
          type="button"
          className={code ? 'seo-code-toggle on' : 'seo-code-toggle'}
          aria-pressed={code}
          aria-label={translate('settings.mcp.code.show')}
          title={translate(code ? 'settings.mcp.code.hide' : 'settings.mcp.code.show')}
          data-mcp-code-toggle=""
          onClick={onToggleCode}
        >
          <BracesIcon size={13} />
        </button>
      </div>
    </div>
  );
}
