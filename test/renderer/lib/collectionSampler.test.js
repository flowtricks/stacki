// Goal: the coordinator behind the picker's sampled entries (src/lib/collectionSampler.ts) never shows an old answer
// over a newer one, never loses what is shown to a failure, and never asks more than it must.
// Method: a sampler over a reader whose answers the test gives by hand, in any order, so each race is played out
// exactly. What is checked is the samples shown and the questions asked.
const test = require('node:test');
const assert = require('node:assert/strict');
const loadRenderer = require('../../helpers/rendererModule');
const { createCollectionSampler } = loadRenderer('src/lib/collectionSampler.ts');

const found = (entry) => ({ kind: 'entry', entry });
const EMPTY = { kind: 'empty' };
const FAILED = { kind: 'failed' };
// The answers' promise callbacks run before this resolves: nothing here waits on a clock.
const settled = () => new Promise((resolve) => setImmediate(resolve));

function sampler() {
  let samples = {};
  const out = [];
  const read = (question) => new Promise((resolve) => out.push({ key: question.key, resolve }));
  const instance = createCollectionSampler((update) => {
    samples = update(samples);
  });
  instance.connect(read);
  const answer = async (value) => {
    const next = out.shift();
    assert.ok(next !== undefined, 'a question is out');
    next.resolve(value);
    await settled();
    return next.key;
  };
  return { instance, out, answer, samples: () => samples, asked: () => out.map((question) => question.key), read };
}
const blog = { key: 'blog', name: 'blog' };

test('an answer from before a change is dropped, and the question asked once more', async () => {
  const { instance, answer, asked, samples } = sampler();
  instance.request(blog);
  instance.contentChanged();
  instance.contentChanged();
  instance.contentChanged();
  assert.deepEqual(asked(), ['blog'], 'one question out, whatever the burst');
  await answer(found({ data: { title: 'old' } }));
  assert.deepEqual(samples(), {}, 'the old answer is not shown');
  assert.deepEqual(asked(), ['blog']);
  await answer(found({ data: { title: 'new' } }));
  assert.deepEqual(samples(), { blog: { data: { title: 'new' } } });
  assert.deepEqual(asked(), [], 'and nothing more is asked');
});

test('what is shown stays through a new question, a failure and a moment of emptiness', async () => {
  const { instance, answer, samples } = sampler();
  instance.listed([{ name: 'blog', count: 2 }]);
  instance.request(blog);
  await answer(found({ data: 1 }));
  const shown = samples();
  for (const reply of [FAILED, EMPTY, found({ data: 1 })]) {
    instance.contentChanged();
    assert.equal(samples(), shown);
    await answer(reply);
    assert.equal(samples(), shown, `${reply.kind} changes nothing, the samples' identity included`);
  }
});

test('a collection that was emptied, or is gone, is let go; one never listed is not', async () => {
  const { instance, answer, samples, asked } = sampler();
  instance.listed([
    { name: 'blog', count: 1 },
    { name: 'news', count: 1 },
  ]);
  instance.inScope([blog, { key: 'news', name: 'news' }, { key: 'docs', name: 'docs' }]);
  await answer(found('b'));
  await answer(found('n'));
  await answer(found('d'));
  instance.contentChanged();
  await answer(EMPTY);
  await answer(found('n'));
  await answer(found('d'));
  assert.deepEqual(samples(), { blog: 'b', news: 'n', docs: 'd' }, 'the list still counts an entry');
  instance.listed([{ name: 'blog', count: 0 }]);
  assert.deepEqual(samples(), { docs: 'd' });
  // The file still reads them, so each is asked for on the next change: the removed one may be back.
  instance.contentChanged();
  assert.deepEqual(asked().sort(), ['blog', 'docs', 'news']);
});

test('only what the file reads and the picker shows is asked for again', async () => {
  const { instance, answer, samples, asked } = sampler();
  instance.inScope([{ key: 'blog#a', name: 'blog', id: 'a' }]);
  await answer(found('a'));
  instance.request({ key: 'blog[1]', name: 'blog', index: 1 });
  await answer(found('one'));
  instance.request({ key: 'blog[2]', name: 'blog', index: 2 });
  await answer(found('two'));
  instance.inScope([{ key: 'blog#b', name: 'blog', id: 'b' }]);
  await answer(found('b'));
  assert.deepEqual(Object.keys(samples()).sort(), ['blog#a', 'blog#b', 'blog[1]', 'blog[2]'], 'kept while nothing changes');
  instance.contentChanged();
  assert.deepEqual(asked().sort(), ['blog#b', 'blog[2]']);
  assert.deepEqual(Object.keys(samples()).sort(), ['blog#b', 'blog[2]']);
});

test('an empty or failed row is asked for when opened again; an entry read or a question out is not', async () => {
  const { instance, answer, asked } = sampler();
  for (const reply of [EMPTY, FAILED, found(1)]) {
    instance.request(blog);
    instance.request(blog);
    await answer(reply);
    // The second request met a question that was out.
    assert.deepEqual(asked(), []);
  }
  instance.request(blog);
  assert.deepEqual(asked(), []);
});

test('nothing is asked with nobody to answer; what was wanted is asked on connecting, and a reset drops late answers', async () => {
  const { instance, answer, asked, samples, read } = sampler();
  instance.connect(undefined);
  instance.request(blog);
  assert.deepEqual(asked(), []);
  instance.connect(read);
  assert.deepEqual(asked(), ['blog']);
  instance.reset();
  await answer(found('another project'));
  assert.deepEqual(samples(), {});
  assert.throws(() => instance.request({ key: '', name: 'blog' }), /A sample is filed under a key/);
});
