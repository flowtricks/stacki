// Goal: an audit's icon is chosen from the WORDS of its name (docs/lint-audits.md, "How an audit's icon is chosen"):
// whole tokens, never substrings; the first matching row wins; a name with no known word takes its category's icon.
// Methodology: a table of real, well-known rule ids from ESLint core, eslint-plugin-astro (and its jsx-a11y rules),
// Stylelint's standard rules and Lighthouse 13 audit ids with the icon each must get; every recommended audit Stacki
// ships must resolve by a word, not by the fallback; substring traps; and totality: any string in, a panel icon out.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseLintAuditIcon, lintAuditIcon, lintNameWords } from '#dist/shared/properties/lintAudits/lintAuditIcon.js';
import { LINT_AUDIT_ICONS } from '#dist/shared/properties/lintAudits/lintAuditsTypes.js';
import { CUSTOM_AUDIT_ICONS } from '#dist/shared/properties/customAudits.js';
import { RECOMMENDED_AUDITS } from '#dist/shared/properties/lintAudits/lintRecommended.js';
import { lintRuleCategory } from '#dist/shared/properties/lintAudits/lintRuleFacts.js';

type Tool = 'eslint' | 'stylelint' | 'lighthouse';

function iconOf(tool: Tool, ruleId: string, lighthouseCategory?: string): string {
  return lintAuditIcon({ tool, ruleId, category: lintRuleCategory(tool, ruleId, lighthouseCategory) });
}

test('the icon set is the one the Audits panel draws for custom audits', () => {
  assert.deepEqual([...LINT_AUDIT_ICONS], [...CUSTOM_AUDIT_ICONS]);
});

test('names split into whole words at punctuation and camelCase, keeping digits with their letters', () => {
  assert.deepEqual(lintNameWords('astro/jsx-a11y/alt-text'), ['astro', 'jsx', 'a11y', 'alt', 'text']);
  assert.deepEqual(lintNameWords('noAriaHidden'), ['no', 'aria', 'hidden']);
  assert.deepEqual(lintNameWords('categories:best-practices'), ['categories', 'best', 'practices']);
  assert.deepEqual(lintNameWords('h1_has.title'), ['h1', 'has', 'title']);
  assert.deepEqual(lintNameWords(''), []);
});

const KNOWN: readonly (readonly [Tool, string, string, string?])[] = [
  // eslint-plugin-astro's accessibility rules (jsx-a11y names).
  ['eslint', 'astro/jsx-a11y/alt-text', 'image'],
  ['eslint', 'astro/jsx-a11y/anchor-has-content', 'link'],
  ['eslint', 'astro/jsx-a11y/anchor-is-valid', 'link'],
  ['eslint', 'astro/jsx-a11y/anchor-ambiguous-text', 'link'],
  ['eslint', 'astro/jsx-a11y/heading-has-content', 'heading'],
  ['eslint', 'astro/jsx-a11y/iframe-has-title', 'accessibility'],
  ['eslint', 'astro/jsx-a11y/tabindex-no-positive', 'accessibility'],
  ['eslint', 'astro/jsx-a11y/aria-props', 'accessibility'],
  ['eslint', 'astro/jsx-a11y/no-autofocus', 'accessibility'],
  ['eslint', 'astro/jsx-a11y/html-has-lang', 'globe'],
  ['eslint', 'astro/jsx-a11y/no-aria-hidden-on-focusable', 'hide'],
  ['eslint', 'astro/jsx-a11y/label-has-associated-control', 'form'],
  ['eslint', 'astro/jsx-a11y/autocomplete-valid', 'form'],
  ['eslint', 'astro/jsx-a11y/media-has-caption', 'image'],
  ['eslint', 'astro/jsx-a11y/click-events-have-key-events', 'accessibility'],
  ['eslint', 'jsx-a11y/img-redundant-alt', 'image'],
  // eslint-plugin-astro's own rules and ESLint core.
  ['eslint', 'astro/no-set-html-directive', 'braces'],
  ['eslint', 'astro/no-unused-css-selector', 'braces'],
  ['eslint', 'no-alert', 'braces'],
  ['eslint', 'no-console', 'braces'],
  ['eslint', 'no-debugger', 'braces'],
  ['eslint', 'no-unused-vars', 'braces'],
  ['eslint', 'import/no-unresolved', 'file'],
  // Stylelint's standard rules and a plugin.
  ['stylelint', 'color-no-hex', 'droplet'],
  ['stylelint', 'color-named', 'droplet'],
  ['stylelint', 'declaration-no-important', 'layers'],
  ['stylelint', 'selector-max-id', 'hash'],
  ['stylelint', 'font-family-no-missing-generic-family-keyword', 'text'],
  ['stylelint', 'unit-disallowed-list', 'ruler'],
  ['stylelint', 'length-zero-no-unit', 'ruler'],
  ['stylelint', 'no-duplicate-selectors', 'braces'],
  ['stylelint', 'scale-unlimited/declaration-strict-value', 'variable'],
  ['stylelint', 'custom-property-pattern', 'variable'],
  ['stylelint', 'declaration-property-value-no-unknown', 'braces'],
  // Lighthouse 13 audits and categories.
  ['lighthouse', 'largest-contentful-paint', 'gauge', 'performance'],
  ['lighthouse', 'first-contentful-paint', 'gauge', 'performance'],
  ['lighthouse', 'cumulative-layout-shift', 'block', 'performance'],
  ['lighthouse', 'total-blocking-time', 'clock', 'performance'],
  ['lighthouse', 'server-response-time', 'clock', 'performance'],
  ['lighthouse', 'total-byte-weight', 'chart', 'performance'],
  ['lighthouse', 'render-blocking-insight', 'gauge', 'performance'],
  ['lighthouse', 'image-delivery-insight', 'image', 'performance'],
  ['lighthouse', 'unused-javascript', 'braces', 'performance'],
  ['lighthouse', 'color-contrast', 'contrast', 'accessibility'],
  ['lighthouse', 'image-alt', 'image', 'accessibility'],
  ['lighthouse', 'meta-description', 'tag', 'seo'],
  ['lighthouse', 'document-title', 'tag', 'seo'],
  ['lighthouse', 'link-text', 'link', 'seo'],
  ['lighthouse', 'hreflang', 'globe', 'seo'],
  ['lighthouse', 'is-crawlable', 'link', 'seo'],
  ['lighthouse', 'duplicate-id-aria', 'hash', 'accessibility'],
  ['lighthouse', 'categories:performance', 'gauge'],
  ['lighthouse', 'categories:accessibility', 'accessibility'],
  ['lighthouse', 'categories:seo', 'tag'],
  ['lighthouse', 'categories:best-practices', 'star'],
];

test('well-known rule ids get the icon their words name', () => {
  for (const [tool, ruleId, expected, lighthouseCategory] of KNOWN) {
    assert.equal(iconOf(tool, ruleId, lighthouseCategory), expected, `${tool} ${ruleId}`);
  }
});

test('every recommended audit resolves by a word, never by the category fallback', () => {
  for (const entry of RECOMMENDED_AUDITS) {
    const choice = chooseLintAuditIcon({ tool: entry.tool, ruleId: entry.ruleId, category: entry.category, title: entry.title });
    assert.notEqual(choice.source, 'category', `${entry.id} (${entry.ruleId}) fell back to its category`);
  }
});

test('words match whole, never inside another word', () => {
  // `alt` is inside `default`, `tag` inside `stage`, `id` inside `valid`, `rem` inside `remove`, `em` inside `empty`.
  const traps = ['default-case', 'stage-order', 'valid-typeof', 'no-useless-rename', 'no-empty', 'prefer-template', 'no-param-reassign'];
  for (const ruleId of traps) {
    const choice = chooseLintAuditIcon({ tool: 'eslint', ruleId, category: 'code' });
    assert.notEqual(choice.icon, 'image', ruleId);
    assert.notEqual(choice.icon, 'tag', ruleId);
    assert.notEqual(choice.icon, 'hash', ruleId);
    assert.notEqual(choice.icon, 'ruler', ruleId);
  }
  assert.equal(chooseLintAuditIcon({ tool: 'eslint', ruleId: 'default-case', category: 'code' }).source, 'category');
});

test('the rule id decides before the plugin and the title', () => {
  const choice = chooseLintAuditIcon({ tool: 'eslint', ruleId: 'no-console', plugin: 'a11y', category: 'code', title: 'Images have alt text' });
  assert.deepEqual(choice, { icon: 'braces', source: 'rule' });
  assert.deepEqual(chooseLintAuditIcon({ tool: 'eslint', ruleId: 'eqeqeq', category: 'code', title: 'Colours come from variables' }), {
    icon: 'droplet',
    source: 'title',
  });
  assert.deepEqual(chooseLintAuditIcon({ tool: 'stylelint', ruleId: 'xyz/abc', plugin: 'xyz', category: 'css' }), { icon: 'variable', source: 'category' });
});

test('the function is total: any string gives one of the panel icons, without throwing', () => {
  const huge = `${'word-'.repeat(200_000)}alt`;
  const inputs = ['', ' ', '///', ':::', '\u0000', '💥', 'Ω-ß', huge, 'a'.repeat(1_000_000), 'categories:', '@', '@scope/'];
  for (const ruleId of inputs) {
    for (const category of ['accessibility', 'seo', 'performance', 'best-practices', 'css', 'code'] as const) {
      const icon = lintAuditIcon({ tool: 'eslint', ruleId, category, title: ruleId, plugin: ruleId });
      assert.ok(
        LINT_AUDIT_ICONS.some((candidate) => candidate === icon),
        `${ruleId.slice(0, 20)} → ${icon}`,
      );
    }
  }
  assert.equal(lintAuditIcon({ tool: 'eslint', ruleId: huge, category: 'code' }), 'image');
});
