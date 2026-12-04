// A font loaded outside Astro's font setup (an `@font-face` rule, a Google Fonts link, a Fontsource import, a
// Tailwind theme): its family and where it is, "Move to Astro fonts" as a visible button (off, with the reason
// in its tip, when it cannot be moved), the `{}` button that shows the code that loads it, and the `⋯` menu that
// shows its file in the Files panel. Nothing is rewritten unless the person asks; the move keeps the original.
import { useState } from 'react';
import type { OtherSetup } from '../../../../shared/properties/fonts/fontsContract';
import type { CodeLanguage } from '../../../ui/codeHighlight';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CodeBlock } from '../../../ui/CodeBlock';
import { CodeBraceButton } from '../../../ui/CodeBraceButton';
import { FileIcon, FolderOpenIcon } from '../../../ui/Icons';
import MoreMenu from '../../../ui/MoreMenu';
import TipAnchor from '../../../ui/TipAnchor';
import type { CardContext } from '../card/cardContext';
import { OTHER_KEYS } from '../fontsText';
import { setupBlockedText } from './otherText';

function languageOf(setup: OtherSetup): CodeLanguage {
  switch (setup.kind) {
    case 'font-face':
      return 'css';
    case 'google-link':
      return setup.file.endsWith('.css') ? 'css' : 'astro';
    case 'fontsource-package':
      return setup.file.endsWith('.css') ? 'css' : 'typescript';
    case 'tailwind-theme':
      return 'javascript';
    case 'loose-file':
      return 'css';
    default: {
      const exhaustive: never = setup.kind;
      return exhaustive;
    }
  }
}

export function OtherSetupRow({ context, setup }: { readonly context: CardContext; readonly setup: OtherSetup }) {
  const translate = useTranslate();
  const [code, setCode] = useState(false);
  const family = setup.family;
  const kind = translate(OTHER_KEYS[setup.kind]);
  const notMovable =
    family === undefined || !setup.movable ? translate(setup.kind === 'tailwind-theme' ? 'fonts.other.cantMoveTailwind' : 'fonts.other.cantMove') : undefined;
  const blocked = notMovable ?? setupBlockedText(translate, context.state, context.host.access, context.state.block === undefined ? undefined : 'blocked');
  const openFile = context.host.openFile;
  const move = (name: string): void =>
    context.act({
      kind: 'review',
      title: translate('fonts.change.moveTitle', { family: name }),
      deleteSwitch: false,
      state: context.state,
      changeOf: (current) => ({
        kind: 'migrate',
        revision: current.revision,
        setup: { kind: setup.kind, file: setup.file, family: name },
        head: current.heads[0]?.file,
        connectRoles: true,
      }),
    });
  return (
    <div className="ui-row fonts-loose fonts-other" data-other={setup.kind}>
      <div className="fonts-loose-head">
        <span className="fonts-row-text">
          <span className="fonts-other-name">{family ?? kind}</span>
          <TipAnchor text={`${kind} · ${setup.file}`} className="fonts-loose-files">
            <FileIcon size={12} />
            <span className="fonts-loose-names">{setup.file.split('/').at(-1)}</span>
          </TipAnchor>
        </span>
        <span className="fonts-loose-actions">
          <TipAnchor text={blocked}>
            <button
              type="button"
              className="fonts-setup"
              disabled={blocked !== undefined}
              data-action="move"
              onClick={() => (family === undefined ? undefined : move(family))}
            >
              {translate('fonts.other.move')}
            </button>
          </TipAnchor>
          {setup.code !== undefined && (
            <CodeBraceButton
              className="fonts-code-toggle"
              label={translate('fonts.code.show', { family: family ?? kind })}
              tip={translate(code ? 'fonts.code.hide' : 'fonts.code.show', { family: family ?? kind })}
              pressed={code}
              marker="data-code-toggle"
              onClick={() => setCode(!code)}
            />
          )}
          {openFile !== undefined && (
            <MoreMenu
              title={translate('fonts.other.more', { name: family ?? kind })}
              className="fonts-more-menu"
              width={220}
              items={[
                {
                  label: translate('fonts.other.showInFiles', { file: setup.file.split('/').at(-1) ?? setup.file }),
                  icon: <FolderOpenIcon size={12} />,
                  onSelect: () => openFile(setup.file, undefined),
                },
              ]}
            />
          )}
        </span>
      </div>
      {code && setup.code !== undefined && (
        <CodeBlock
          text={setup.code}
          language={languageOf(setup)}
          className="fonts-code-block"
          label={translate('fonts.code.label', { family: family ?? kind })}
        />
      )}
    </div>
  );
}
