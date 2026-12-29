// Goal: the counter that tests use to say how work grows (test/helpers/countedWork.ts) gives the same number every time,
// and tells linear work from quadratic, whether the work is a loop, a string search or a pattern.
// Method: small functions whose growth is known, each counted at one size and at eight times it. Linear reads about 8,
// quadratic about 64. A search that starts partway is charged only for what it reads from there, so a scan that finds
// one line after another is linear.
import { countWork, workGrowth } from '../../helpers/countedWork.ts';
import assert from 'node:assert/strict';
import test from 'node:test';

const SIZE = 100;
const growthOf = (work: (size: number) => unknown): number => workGrowth({ small: () => void work(SIZE), large: () => void work(SIZE * 8) });
const linear = (growth: number): void => {
  assert.ok(growth > 5, `linear work reads about 8 (${growth})`);
  assert.ok(growth < 10, `linear work reads about 8 (${growth})`);
};
const quadratic = (growth: number): void => assert.ok(growth > 40, `quadratic work reads about 64 (${growth})`);

const sum = (size: number): number => {
  let total = 0;
  for (let index = 0; index < size; index += 1) {
    total += index;
  }
  return total;
};

test('a loop is counted once each time round', () => {
  linear(growthOf(sum));
  quadratic(
    growthOf((size) => {
      let total = 0;
      for (let index = 0; index < size; index += 1) {
        total += sum(size);
      }
      return total;
    }),
  );
});

test('a search is counted by the text it reads', () => {
  const lines = (size: number): string => 'row\n'.repeat(size);
  linear(
    growthOf((size) => {
      const text = lines(size);
      let found = 0;
      for (let at = text.indexOf('\n'); at >= 0 && at < text.length - 1; at = text.indexOf('\n', at + 1)) {
        found += 1;
      }
      return found;
    }),
  );
  quadratic(growthOf((size) => Array.from({ length: size }, () => lines(size).indexOf('absent'))));
});

test('a pattern is counted by the text it reads', () => {
  linear(growthOf((size) => 'word '.repeat(size).match(/\w+/g)));
  linear(growthOf((size) => 'word '.repeat(size).replace(/ /g, '')));
  quadratic(growthOf((size) => Array.from({ length: size }, () => /absent/.test('word '.repeat(size)))));
});

test('the same work gives the same count, and the methods are the engine’s own afterwards', () => {
  const before = [RegExp.prototype.exec, String.prototype.indexOf];
  const work = (): void => void sum(SIZE);
  assert.deepEqual(countWork(work), countWork(work));
  assert.throws(
    () =>
      countWork(() => {
        throw new Error('the work failed');
      }),
    /the work failed/,
  );
  assert.deepEqual([RegExp.prototype.exec, String.prototype.indexOf], before);
});
