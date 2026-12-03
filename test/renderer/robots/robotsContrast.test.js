// Goal: every text and icon colour the robots.txt panel's "Who can visit" list draws stays readable (WCAG AA, 4.5:1)
// on every surface it is drawn on: the panel, a hovered row, a menu's own fill, a Blocked menu's red tint and the
// summary's warning tint. The owner found the inherited "Allowed" too faint to read (2026-12-03); this pins the fix,
// which draws an inherited answer and its link mark in --text-dim instead of --text-faint.
// Method: the app's tokens are read from the first `:root` block of src/app/styles.css and the colour each rule of
// src/features/robots/robots.css gives a part is read from that sheet as text, so a later change to either file is
// what is measured. Translucent fills (rgba tokens, `color-mix(in srgb, X N%, transparent)`) are composited over the
// panel, then over a hovered row, and WCAG 2 relative luminance gives each pair's contrast. The app draws one theme
// today (dark: src/features/apps/appTheme.ts), so that is the theme measured; a light theme adds its `:root` here.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { repoPath } = require('../../helpers/sources.js');

const AA_NORMAL = 4.5;

function rootTokens() {
  const css = fs.readFileSync(repoPath('src/app/styles.css'), 'utf8');
  const block = /:root\s*\{([\s\S]*?)\n\}/.exec(css);
  assert.ok(block, 'styles.css: no :root block');
  const tokens = new Map();
  for (const match of block[1].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    tokens.set(match[1], match[2].trim());
  }
  return tokens;
}

function resolve(tokens, name) {
  let value = tokens.get(name);
  for (let depth = 0; depth < 8; depth += 1) {
    assert.ok(value !== undefined, `token ${name} is not defined`);
    const alias = /^var\((--[a-z0-9-]+)\)$/.exec(value);
    if (alias === null) {
      return value;
    }
    value = tokens.get(alias[1]);
  }
  throw new Error(`token ${name}: alias chain too deep`);
}

function parseColor(text) {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
  if (hex !== null) {
    const digits = hex[1].length === 3 ? [...hex[1]].map((digit) => digit + digit).join('') : hex[1];
    return { rgb: [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16)), alpha: 1 };
  }
  const rgba = /^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)$/.exec(text);
  if (rgba !== null) {
    return { rgb: [rgba[1], rgba[2], rgba[3]].map(Number), alpha: Number(rgba[4]) };
  }
  throw new Error(`unreadable colour: ${text}`);
}

function over(color, base) {
  return color.rgb.map((channel, i) => base[i] + (channel - base[i]) * color.alpha);
}

function luminance(rgb) {
  const linear = rgb.map((channel) => {
    const unit = channel / 255;
    return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(first, second) {
  const [light, dark] = [luminance(first), luminance(second)].sort((left, right) => right - left);
  return (light + 0.05) / (dark + 0.05);
}

/** A fill as robots.css writes it: a token, or `color-mix(in srgb, var(--x) N%, transparent)`. */
function fill(tokens, text) {
  const mix = /^color-mix\(in srgb, var\((--[a-z0-9-]+)\) (\d+)%, transparent\)$/.exec(text);
  if (mix !== null) {
    const color = parseColor(resolve(tokens, mix[1]));
    return { rgb: color.rgb, alpha: (color.alpha * Number(mix[2])) / 100 };
  }
  const token = /^var\((--[a-z0-9-]+)\)$/.exec(text);
  assert.ok(token, `unreadable fill: ${text}`);
  return parseColor(resolve(tokens, token[1]));
}

/** The value a declaration in robots.css gives, for the rule whose selector list contains `selector`. */
function declared(selector, property) {
  const css = fs.readFileSync(repoPath('src/features/robots/robots.css'), 'utf8');
  for (const rule of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const selectors = rule[1]
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split(',')
      .map((each) => each.trim());
    if (selectors.includes(selector)) {
      const value = new RegExp(`(?:^|;|\\s)${property}:\\s*([^;]+);`).exec(rule[2]);
      if (value !== null) {
        return value[1].trim();
      }
    }
  }
  throw new Error(`robots.css: no ${property} for ${selector}`);
}

test('the contrast helpers match known WCAG ratios and read the fills robots.css writes', () => {
  assert.equal(contrast([255, 255, 255], [0, 0, 0]), 21);
  assert.deepEqual(over({ rgb: [255, 255, 255], alpha: 0.5 }, [0, 0, 0]), [127.5, 127.5, 127.5]);
  const tokens = new Map([['--red', '#ff0000']]);
  assert.deepEqual(fill(tokens, 'color-mix(in srgb, var(--red) 18%, transparent)'), { rgb: [255, 0, 0], alpha: 0.18 });
  assert.throws(() => fill(tokens, 'red'), /unreadable fill/);
  assert.throws(() => declared('.no-such-rule', 'color'), /no color/);
});

test('every colour in the Who can visit list clears AA on the panel and on a hovered row', () => {
  const tokens = rootTokens();
  const panel = parseColor(resolve(tokens, '--bg-panel')).rgb;
  const hovered = over(parseColor(resolve(tokens, '--bg-hover')), panel);
  const menu = (base) => over(parseColor(resolve(tokens, '--bg-input')), base);
  const tinted = (selector, base) => over(fill(tokens, declared(selector, 'background')), base);
  const text = (selector) => parseColor(resolve(tokens, /^var\((--[a-z0-9-]+)\)$/.exec(declared(selector, 'color'))[1])).rgb;

  // An inherited answer, its link mark and chevron: no fill of their own, so the row's.
  const inherit = text('.robots-editor .dd-trigger.robots-access-inherit .dd-label');
  assert.deepEqual(text('.robots-editor .dd-trigger.robots-access-inherit .dd-icon'), inherit, 'the link mark is drawn as the answer is');
  const pairs = [
    ['inherited answer on the panel', inherit, panel],
    ['inherited answer on a hovered row', inherit, hovered],
    ['own answer on its menu', text('.robots-editor .dd-trigger.robots-access-own .dd-label'), menu(panel)],
    ['own answer on its menu in a hovered row', text('.robots-editor .dd-trigger.robots-access-own .dd-label'), menu(hovered)],
    [
      'Blocked on its red menu',
      text('.robots-editor .dd-trigger.robots-access-own .dd-label'),
      tinted('.robots-editor .dd-trigger.robots-access-blocked', panel),
    ],
    [
      'Blocked on its red menu in a hovered row',
      text('.robots-editor .dd-trigger.robots-access-own .dd-label'),
      tinted('.robots-editor .dd-trigger.robots-access-blocked', hovered),
    ],
    ['a read-only Blocked answer', parseColor(resolve(tokens, '--red')).rgb, hovered],
    ["a group's icon on a hovered row", text('.robots-kind-icon'), hovered],
    ['a chevron on a hovered row', text('.robots-chevron'), hovered],
    ['a name on a hovered row', text('.robots-name'), hovered],
    ['the summary on its warning tint', text('.robots-summary'), tinted('.robots-summary-warn', panel)],
    ['the Other crawlers caption', text('.robots-caption'), panel],
  ];
  for (const [label, foreground, background] of pairs) {
    const ratio = contrast(foreground, background);
    assert.ok(ratio >= AA_NORMAL, `${label}: ${ratio.toFixed(2)}:1, needs ${AA_NORMAL}:1`);
  }
});

test('an inherited answer is never drawn in the faint grey the owner could not read', () => {
  assert.equal(declared('.robots-editor .dd-trigger.robots-access-inherit .dd-label', 'color'), 'var(--text-dim)');
  assert.notEqual(declared('.robots-editor .dd-trigger.robots-access-inherit .dd-icon', 'color'), 'var(--text-faint)');
});
