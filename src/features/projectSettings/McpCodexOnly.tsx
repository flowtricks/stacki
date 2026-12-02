// The servers that are in the person's Codex settings but not in this project, under a collapsible section label
// with a count, the same quiet label and neutral colour as "In this project". The label's tip says where they come
// from, so no (i) mark sits beside it. The list starts collapsed; each server can be brought into the project.
import { useState, type ReactNode } from 'react';
import { assert } from '../../../shared/core/assert';
import type { McpServerItem } from '../../../shared/properties/mcp';
import { MCP_PROVIDERS } from '../../../shared/properties/mcpProviders';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { ChevronDownIcon, ChevronRightIcon } from '../../ui/Icons';
import ProviderLogo from '../../ui/ProviderLogo';
import TipAnchor from '../../ui/TipAnchor';
import { PROBLEM_KEYS, serverLine } from './mcpModel';

export function McpCodexOnly({
  servers,
  busy,
  signIns,
  onAdd,
}: {
  readonly servers: readonly McpServerItem[];
  readonly busy: boolean;
  /** The sign-in rows of one server, as the project's cards show them. */
  readonly signIns: (name: string) => ReactNode;
  readonly onAdd: (name: string) => void;
}) {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  assert(servers.length > 0, 'McpCodexOnly: drawn only when Codex has servers the project lacks');
  const title = translate('settings.mcp.codexOnly.title');
  return (
    <section className="mcp-section" aria-label={title}>
      <TipAnchor text={translate('settings.mcp.codexOnly.body')} className="mcp-disclosure-tip">
        <button type="button" className="mcp-disclosure" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
          <span>{title}</span>
          <span className="mcp-count">{servers.length}</span>
        </button>
      </TipAnchor>
      {open && (
        <div className="mcp-list" role="list">
          {servers.map((item) => (
            <div className="mcp-card" role="listitem" key={item.name}>
              <div className="mcp-card-head">
                <ProviderLogo id={MCP_PROVIDERS.find((provider) => provider.id === item.name.toLowerCase())?.id} name={item.name} />
                <div className="mcp-card-text">
                  <span className="mcp-card-name">{item.name}</span>
                  <span className="mcp-card-line">
                    {item.status === 'server' ? serverLine(translate, item.summary) : translate('settings.mcp.codexOnly.unreadable')}
                  </span>
                </div>
                {item.status === 'server' ? (
                  <button type="button" className="mcp-small-button" disabled={busy} onClick={() => onAdd(item.name)}>
                    {translate('settings.mcp.codexOnly.add')}
                  </button>
                ) : (
                  <span className="mcp-chip mcp-chip-muted">{translate(PROBLEM_KEYS[item.problem.code])}</span>
                )}
              </div>
              {signIns(item.name)}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
