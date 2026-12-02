// The Settings tab for a loop's Code row (src/editor/templateCodeRow.ts): the code
// the loop runs before its markup, highlighted and read only, and what it declares.
// The code is the person's, so the panel never rewrites it: Edit code opens the
// Code panel, whose editor holds the whole file with these lines selected and saves
// through the page's ordinary source edits. Why it is there is the title's tooltip,
// not a paragraph (the owner's rule for explanations).
import { CodeBlock, CodeInline } from '../../ui/CodeBlock';
import { CodeIcon } from '../../ui/Icons';
import { PanelHeader } from '../../ui/PanelHeader';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { assert } from '../../../shared/core/assert';
import { templateCodeNamesText, type TemplateCodeSelection } from '../../editor/templateCodeRow';
import './templateCode.css';

export function TemplateCodePanel({
  selection,
  onOpenCodePanel,
}: {
  readonly selection: TemplateCodeSelection;
  readonly onOpenCodePanel: (() => void) | undefined;
}) {
  const translate = useTranslate();
  const { code } = selection;
  const names = templateCodeNamesText(code.names);
  const tip = translate(code.shape === 'around' ? 'structure.code.tipAround' : 'structure.code.tip');
  return (
    <div className="panel-section grow template-code-panel" style={{ flex: '1 1 50%', overflow: 'hidden' }}>
      <PanelHeader title={translate('props.templateCode.title')} titleHint={tip} />
      {names !== '' && (
        <div className="props-field template-code-names">
          <span className="prop-label">{translate('props.templateCode.declares')}</span>
          <CodeInline text={names} language="typescript" />
        </div>
      )}
      <div className="template-code-block">
        <CodeBlock text={dedentedCode(code.code)} language="typescript" label={translate('props.templateCode.title')} />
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

/** The code with the indentation its lines after the first share taken off, as it reads on its own. */
export function dedentedCode(code: string): string {
  const lines = code.split('\n');
  assert(lines.length >= 1, 'dedentedCode: code has a first line');
  const indents = lines
    .slice(1)
    .filter((line) => line.trim() !== '')
    .map((line) => (line.match(/^[ \t]*/) ?? [''])[0].length);
  const shared = indents.length === 0 ? 0 : Math.min(...indents);
  assert(shared >= 0, 'dedentedCode: an indent is never negative');
  return lines.map((line, index) => (index === 0 ? line : line.slice(Math.min(shared, (line.match(/^[ \t]*/) ?? [''])[0].length)))).join('\n');
}
