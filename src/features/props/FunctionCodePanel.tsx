// The Settings tab for a Code block: markup a function in the template draws (a FunctionNode,
// `{(() => { const x = …; return <p>{x}</p>; })()}`). Its code is the person's, so the panel shows
// it highlighted and read only, and Edit code opens the Code panel on its lines; the markup it
// returns is selected and edited as its own rows. Why it is there is the title's tooltip.
import { CodeBlock } from '../../ui/CodeBlock';
import { CodeIcon } from '../../ui/Icons';
import { PanelHeader } from '../../ui/PanelHeader';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { assert } from '../../../shared/core/assert';
import type { FunctionNode } from '../../../shared/page/pageNode';
import { dedentedCode } from './TemplateCodePanel';
import './templateCode.css';

export function FunctionCodePanel({ node, onOpenCodePanel }: { readonly node: FunctionNode; readonly onOpenCodePanel: (() => void) | undefined }) {
  const translate = useTranslate();
  const label = translate('structure.function.label');
  return (
    <div className="panel-section grow template-code-panel" style={{ flex: '1 1 50%', overflow: 'hidden' }}>
      <PanelHeader title={label} titleHint={translate('structure.function.tip')} />
      <div className="template-code-block">
        <CodeBlock text={dedentedCode(functionCodeText(node))} language="typescript" label={label} />
      </div>
      {onOpenCodePanel !== undefined && (
        <div className="props-field">
          <button className="primary template-code-edit" onClick={onOpenCodePanel}>
            <CodeIcon size={13} /> {translate('props.sources.editCode')}
          </button>
        </div>
      )}
    </div>
  );
}

/** The function's text as written, without the braces that put it in the markup: its parts around its markup's. */
export function functionCodeText(node: Pick<FunctionNode, 'parts' | 'source'>): string {
  const written = node.source ?? node.parts.join('…');
  assert(written.startsWith('{'), 'functionCodeText: a function is read with its braces');
  assert(written.endsWith('}'), 'functionCodeText: a function is read with its braces');
  return written.slice(1, -1).trim();
}
