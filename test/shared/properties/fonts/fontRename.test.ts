// Goal: a font's name and main CSS variable, typed into its card, are checked by one rule on both sides of the
// boundary: the card refuses a bad name with the right reason before asking the host anything, and the host's
// request parser refuses the same shapes again. Method: each check given a good name, then the negative space
// (empty, only `--`, capitals, spaces, underscores, double and trailing dashes, unchanged, taken by
// another font or role, taken without regard to case for family names), a very long name taken whole, and the
// `variable` change request parsed good and bad.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseFontChangeRequest } from '#dist/shared/properties/fonts/fontChanges.js';
import { checkFamilyRename, checkVariableRename, isNewFontVariable, variableDraft } from '#dist/shared/properties/fonts/fontRename.js';

const DIGEST = 'a'.repeat(64);

function refusal(result: { readonly ok: true; readonly value: string } | { readonly ok: false; readonly error: string }): string {
  assert.ok(!result.ok, 'refused');
  return result.error;
}

test('a good new variable is accepted, with -- added when it was left out', () => {
  const taken = new Set(['--font-inter', '--primary-family']);
  assert.deepEqual(checkVariableRename('--font-brand', '--font-fraunces', taken), { ok: true, value: '--font-brand' });
  assert.deepEqual(checkVariableRename('  font-brand-2  ', '--font-fraunces', taken), { ok: true, value: '--font-brand-2' });
  assert.equal(variableDraft('display'), '--display');
  assert.equal(variableDraft('   '), '');
});

test('each bad new variable is refused with its reason', () => {
  const taken = new Set(['--font-inter', '--primary-family']);
  const cases: readonly (readonly [string, string])[] = [
    ['', 'empty'],
    ['--', 'empty'],
    ['   ', 'empty'],
    ['--font-fraunces', 'unchanged'],
    ['--Font-Brand', 'shape'],
    ['--font brand', 'shape'],
    ['--font_brand', 'shape'],
    ['--font--brand', 'shape'],
    ['--font-brand-', 'shape'],
    ['---font', 'shape'],
    ['--fönt', 'shape'],
    ['--font-inter', 'taken'],
    ['primary-family', 'taken'],
  ];
  for (const [typed, reason] of cases) {
    assert.equal(refusal(checkVariableRename(typed, '--font-fraunces', taken)), reason, typed);
  }
  assert.equal(isNewFontVariable('--font-a1'), true);
  assert.equal(isNewFontVariable('--font-A1'), false);
});

test('a family name is checked for shape, change and a clash with another font', () => {
  assert.deepEqual(checkFamilyRename(' Brand Sans ', 'Inter', ['Fraunces']), { ok: true, value: 'Brand Sans' });
  assert.equal(refusal(checkFamilyRename('', 'Inter', [])), 'empty');
  const long = 'x'.repeat(5_000);
  assert.deepEqual(checkFamilyRename(long, 'Inter', []), { ok: true, value: long });
  assert.deepEqual(checkVariableRename(`--${long}`, '--font-a', new Set()), { ok: true, value: `--${long}` });
  assert.equal(refusal(checkFamilyRename('Inter', 'Inter', [])), 'unchanged');
  assert.equal(refusal(checkFamilyRename('Quote"Name', 'Inter', [])), 'shape');
  assert.equal(refusal(checkFamilyRename('Brace{', 'Inter', [])), 'shape');
  assert.equal(refusal(checkFamilyRename('fraunces', 'Inter', ['Fraunces'])), 'taken');
});

test('the variable change request parses good and refuses each bad shape', () => {
  const good = { kind: 'variable', revision: DIGEST, cssVariable: '--font-inter', to: '--font-brand' };
  assert.deepEqual(parseFontChangeRequest(good), good);
  // An old variable may be any variable Stacki reads; only the new one has the strict shape.
  assert.deepEqual(parseFontChangeRequest({ ...good, cssVariable: '--Font-Inter' }), { ...good, cssVariable: '--Font-Inter' });
  const bad: readonly unknown[] = [
    { ...good, to: '--font-inter' },
    { ...good, to: '--Font-Brand' },
    { ...good, to: 'font-brand' },
    { ...good, to: '--font brand' },
    { ...good, to: 7 },
    { ...good, to: undefined },
    { ...good, cssVariable: 'font-inter' },
    { ...good, revision: 'nope' },
  ];
  for (const input of bad) {
    assert.throws(() => parseFontChangeRequest(input), JSON.stringify(input));
  }
});
