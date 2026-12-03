// The Code row: the first row inside a loop whose callback, or a function the
// template calls, runs code before the markup it returns (src/editor/templateCodeRow.ts). It names what the code
// declares, its tooltip says what the code is for, and a click selects it as the
// Frontmatter row is selected: the Code panel shows its lines and the Settings tab
// shows it as code. A double click opens it in the code editor. It is never
// dragged, renamed or deleted: the code is the loop's, and so is every edit of it.
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeIcon } from '../../ui/Icons';
import React from 'react';
import type { TemplateCode, TemplateCodeName } from '../../../shared/page/templateCodeTypes';
import './templateCodeRow.css';
import { templateCodeNamesText, templateCodeRowId, templateCodeTip, type TemplateCodeOwner } from '../../editor/templateCodeRow';
import { assert } from '../../../shared/core/assert';

/** How many names the row lists before it stops; the tooltip and the panel list them all. */
const SUMMARY_NAMES_MAX = 4;

export function TemplateCodeRow(props: {
  readonly ownerId: string;
  readonly host: TemplateCodeOwner;
  readonly code: TemplateCode;
  readonly depth: number;
  readonly indent: string;
  readonly selected: boolean;
  readonly onSelect: (id: string) => void;
  readonly onOpenCode: ((id: string) => void) | undefined;
}) {
  const translate = useTranslate();
  const id = templateCodeRowId(props.ownerId);
  const summary = templateCodeSummary(props.code.names);
  const tip = translate(templateCodeTip(props.host, props.code));
  return (
    <div
      className={`structure-node is-code${props.selected ? ' selected' : ''}`}
      data-code-of={props.ownerId}
      data-depth={props.depth}
      data-tooltip={tip}
      style={{ paddingInlineStart: props.indent }}
      onClick={(event) => {
        event.stopPropagation();
        props.onSelect(id);
      }}
      onDoubleClick={(event) => {
        if (props.onOpenCode === undefined) {
          return;
        }
        event.stopPropagation();
        props.onOpenCode(id);
      }}
    >
      <span className="drag-handle is-empty" aria-hidden="true" />
      <span className="icon">
        <CodeIcon size={12} />
      </span>
      <span className="label">{translate('structure.code.label')}</span>
      {summary.shown.length > 0 && (
        // Each name with the type it is written with, the type muted: `label: string, href`.
        <span className="prop-preview" data-tooltip={summary.text}>
          {summary.shown.map((entry, index) => (
            <React.Fragment key={entry.name}>
              {index > 0 && ', '}
              {entry.name}
              {entry.type !== undefined && <span className="template-code-type">: {entry.type}</span>}
            </React.Fragment>
          ))}
          {summary.more && ', …'}
        </span>
      )}
    </div>
  );
}

/** The names a Code row shows: the first few, whether more follow, and all of them as text with their types. */
export function templateCodeSummary(names: readonly TemplateCodeName[]): {
  readonly shown: readonly TemplateCodeName[];
  readonly more: boolean;
  readonly text: string;
} {
  const shown = names.slice(0, SUMMARY_NAMES_MAX);
  assert(shown.length <= SUMMARY_NAMES_MAX, 'templateCodeSummary: the summary is bounded');
  return { shown, more: names.length > shown.length, text: templateCodeNamesText(names) };
}
