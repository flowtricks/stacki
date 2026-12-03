// Goal: a Layout choice rearranges the component canvas the moment it is made. The owner's report: the Layout arrows did
// not change how the frames sat. The choice reached the canvas only through a rewrite of the whole canvas page, drawn
// when the dev server had rendered it again; until then nothing moved. The canvas page's own script now takes an
// `arrange` message and writes each level's arrangement where the page writes it: `data-stacki-arrange` on the root
// for the canvas's own level (none where it is the page's flow), `data-arrange` on a group (none for side by side).
// The negative space: an unknown arrangement, a group the canvas does not have, and a message for another canvas
// change nothing.
// Method: the real page script (canvasChrome.ts chromeScript) runs in jsdom over a canvas page's skeleton, and messages
// are dispatched as the editor's would arrive; the attributes the chrome's arrangement rules hang on are read back.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const loadRenderer = require('../../helpers/rendererModule');
const chrome = loadRenderer('src/features/preview/componentCanvas/canvasChrome.ts');

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

function canvasPage() {
  const dom = new JSDOM(
    `<!doctype html><html><head></head><body data-flow="column">
      <stacki-group data-group="variant=main" data-depth="0"><stacki-frame data-frame="a"></stacki-frame><stacki-frame data-frame="b"></stacki-frame></stacki-group>
      <stacki-group data-group="variant=play" data-depth="0" data-arrange="column"><stacki-frame data-frame="c"></stacki-frame><stacki-frame data-frame="d"></stacki-frame></stacki-group>
    </body></html>`,
    { runScripts: 'outside-only', pretendToBeVisual: true },
  );
  // Without a canvas package, jsdom draws no text: captions are measured at a fixed width.
  dom.window.HTMLCanvasElement.prototype.getContext = () => ({ font: '', measureText: () => ({ width: 40 }) });
  dom.window.eval(chrome.chromeScript(ID));
  const send = (message) =>
    dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data: { type: chrome.CANVAS_MESSAGE, canvas: ID, ...message }, source: dom.window }));
  const read = () => {
    const document = dom.window.document;
    return {
      canvas: document.documentElement.getAttribute('data-stacki-arrange') ?? 'none',
      main: document.querySelector('[data-group="variant=main"]').getAttribute('data-arrange') ?? 'none',
      play: document.querySelector('[data-group="variant=play"]').getAttribute('data-arrange') ?? 'none',
    };
  };
  return { dom, send, read };
}

test('each choice is drawn at once on every level it names, as the page writes it', () => {
  const { dom, send, read } = canvasPage();
  const every = (value) => ({ '*canvas': value, 'variant=main': value, 'variant=play': value });
  send({ command: 'arrange', levels: every('row') });
  assert.deepEqual(read(), { canvas: 'row', main: 'none', play: 'none' }, 'side by side: across a stacked canvas is an attribute, a group’s default is none');
  send({ command: 'arrange', levels: every('column') });
  assert.deepEqual(read(), { canvas: 'none', main: 'column', play: 'column' }, 'stacked: the canvas’s own flow is none');
  send({ command: 'arrange', levels: every('wrap') });
  assert.deepEqual(read(), { canvas: 'wrap', main: 'wrap', play: 'wrap' });
  send({ command: 'arrange', levels: { 'variant=play': 'row' } });
  assert.deepEqual(read(), { canvas: 'wrap', main: 'wrap', play: 'none' }, 'one level alone');
  dom.window.close();
});

test('an unknown arrangement, a missing group or another canvas changes nothing', () => {
  const { dom, send, read } = canvasPage();
  const before = read();
  send({ command: 'arrange', levels: { '*canvas': 'diagonal', 'variant=main': 'grid' } });
  send({ command: 'arrange', levels: { 'variant=gone': 'wrap' } });
  send({ command: 'arrange', levels: 'wrap' });
  dom.window.dispatchEvent(
    new dom.window.MessageEvent('message', {
      data: { type: chrome.CANVAS_MESSAGE, canvas: 'another', command: 'arrange', levels: { '*canvas': 'wrap' } },
      source: dom.window,
    }),
  );
  assert.deepEqual(read(), before);
  assert.equal(dom.window.document.querySelectorAll('[data-arrange="wrap"]').length, 0);
  dom.window.close();
});
