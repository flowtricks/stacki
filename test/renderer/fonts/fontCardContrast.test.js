// Goal: every text and control colour the font card uses reads at WCAG AA on the card's own surface: body and muted
// text at 4.5:1 or more, the changed dot and the accent at 3:1 (non-text). The card is one surface, --bg-hover over
// the panel's --bg-panel, and its fields are --bg-input over that. The app ships one (dark) theme; when a light
// theme's tokens appear, this test reads them too.
// Method: read the tokens from src/app/styles.css, composite each translucent fill over the one under it, and
// compute the contrast ratios with the WCAG formula. No browser is needed: the tokens are the whole input.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { repoPath } = require('../../helpers/sources.js');

const css = fs.readFileSync(repoPath('src/app/styles.css'), 'utf8');

function token(name) {
  const match = new RegExp(`--${name}:\\s*([^;]+);`).exec(css);
  assert.ok(match !== null, `the --${name} token exists`);
  return match[1].trim();
}

function channels(colour) {
  if (colour.startsWith('#')) {
    const hex = colour.slice(1);
    const full = hex.length === 3 ? [...hex].map((each) => each + each).join('') : hex;
    return [0, 2, 4].map((at) => Number.parseInt(full.slice(at, at + 2), 16)).concat([1]);
  }
  const numbers = (colour.match(/[\d.]+/g) ?? []).map(Number);
  assert.ok(numbers.length >= 3, `a colour: ${colour}`);
  return [numbers[0], numbers[1], numbers[2], numbers[3] ?? 1];
}

/** A colour over an opaque one, as the screen composites them. */
function over(top, bottom) {
  const [red, green, blue, alpha] = channels(top);
  return [red, green, blue].map((channel, index) => channel * alpha + bottom[index] * (1 - alpha));
}

function luminance(rgb) {
  return rgb
    .map((value) => {
      const linear = value / 255;
      return linear <= 0.03928 ? linear / 12.92 : ((linear + 0.055) / 1.055) ** 2.4;
    })
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
}

function ratio(first, second) {
  const [light, dark] = [luminance(first), luminance(second)].sort((left, right) => right - left);
  return (light + 0.05) / (dark + 0.05);
}

const panel = over(token('bg-panel'), [0, 0, 0]);
const card = over(token('bg-hover'), panel);
const field = over(token('bg-input'), card);

test('text on the card and in its fields reads at AA (4.5:1)', () => {
  for (const [name, surface] of [
    ['card', card],
    ['field', field],
  ]) {
    for (const text of ['text', 'text-dim', 'text-faint']) {
      const value = ratio(over(token(text), surface), surface);
      assert.ok(value >= 4.5, `--${text} on the ${name}: ${value.toFixed(2)}:1`);
    }
  }
});

test('the accent (changed dot, focus ring) stands out from the card at 3:1', () => {
  const value = ratio(over(token('accent'), card), card);
  assert.ok(value >= 3, `--accent on the card: ${value.toFixed(2)}:1`);
});

test('the contrast formula itself is right', () => {
  assert.equal(Math.round(ratio([255, 255, 255], [0, 0, 0])), 21);
  assert.equal(ratio([10, 10, 10], [10, 10, 10]), 1);
});
