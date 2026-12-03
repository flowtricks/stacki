// The '?' beside a sitemap idea a designer may not know (what a sitemap is for, pages built on each visit, an out of
// date build, missing pages). It wears the Props panel's '?' (`.prop-tip-icon` and its glyph, src/app/styles.css),
// so help looks the same across the app, and explains through the app's own tooltip (TipAnchor), never a native
// title. Features import each other only along the edges eslint.config.mjs lists, so this draws the look rather
// than importing PropTip itself. `topic` names the idea for the test that every control and section has its help.
import { assert } from '../../../shared/core/assert';
import { HelpCircleIcon } from '../../ui/Icons';
import TipAnchor from '../../ui/TipAnchor';

export function HelpTip({ text, topic }: { readonly text: string; readonly topic: string }) {
  assert(text.length > 0, 'HelpTip: the explanation is not empty');
  assert(topic.length > 0, 'HelpTip: the idea is named');
  return (
    <TipAnchor text={text} className="sitemap-help">
      <span className="prop-tip-icon" role="note" aria-label={text} tabIndex={0} data-sitemap-help={topic}>
        <HelpCircleIcon size={13} />
      </span>
    </TipAnchor>
  );
}
