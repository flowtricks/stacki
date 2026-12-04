// The '?' beside a sitemap idea a designer may not know (what a sitemap is for, pages built on each visit, an out of
// date build, missing pages). It is the app's shared '?' (src/ui/HelpTip.tsx), so help looks and behaves the same in
// every panel; this wrapper only names the idea (`topic`) for the test that every control and section has its help.
import { assert } from '../../../shared/core/assert';
import HelpTip from '../../ui/HelpTip';

export function SitemapHelp({ text, topic }: { readonly text: string; readonly topic: string }) {
  assert(text.length > 0, 'SitemapHelp: the explanation is not empty');
  assert(topic.length > 0, 'SitemapHelp: the idea is named');
  return (
    <span className="sitemap-help" data-sitemap-help={topic}>
      <HelpTip text={text} />
    </span>
  );
}
