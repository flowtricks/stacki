// Goal: a Fragment is selectable on the canvas the way a loop is. A Fragment has
// no element, so where it renders words alone (`<Fragment set:html={text} />` in
// a Paragraph) the browser names the element around them, and a click on the
// words selected the Paragraph: the Fragment could be outlined from the Navigator
// and never reached from the canvas. The rule now, for Fragments and loops alike:
// an element under the pointer is itself; the space between two things a Fragment
// or a loop renders is that Fragment or loop (the union rule, loopGapHit.test.js);
// and words a Fragment or a loop renders with nothing of their own are its, where
// the words are drawn. Of two holders drawing the same box the outermost wins, as
// for unions.
// Method: the built preload over a jsdom page marked as the serializer marks it,
// with every box and every line of words stated, elementFromPoint answering from
// the boxes, and the editor naming its Fragments and loops in `avb:track` as the
// app does (src/features/preview/wordHolders.ts). It reads what hover, click,
// right-click and double-click report for each spot. Negative space: the space
// beside a short last line is the element's, a text node written beside a block
// sibling stays its element's, an empty Fragment cannot be hit and does not
// throw, and words whose holder the editor did not name stay their element's.
const assert = require('node:assert/strict');
const Module = require('node:module');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');
const { waitFor } = require('../../helpers/waitFor.js');

const marked = (nodePath, html) => `<!--avb-s:${nodePath}-->${html}<!--avb-e:${nodePath}-->`;
const tile = (nodePath, name) => marked(nodePath, `<div data-box="${name}"></div>`);

const PAGE = `<!doctype html><body>${marked(
  '0',
  `<section data-box="section">${[
    // A Paragraph holding a Fragment of words, as in a card's component.
    marked('0.0', `<p data-box="para">${marked('0.0.0', 'Fragment words')}</p>`),
    // A text node beside a block sibling: marked, but words of the element.
    marked('0.1', `<div data-box="block">${marked('0.1.0', 'Plain words')}${tile('0.1.1', 'blockTile')}</div>`),
    // A Fragment inside a Fragment.
    marked('0.2', `<p data-box="nested">${marked('0.2.0', marked('0.2.0.0', 'Nested words'))}</p>`),
    // A loop of Fragments of words.
    marked('0.3', `<p data-box="loopFragments">${marked('0.3.0', marked('0.3.0.0', 'Item one') + ' ' + marked('0.3.0.0', 'Item two'))}</p>`),
    // A loop of one item that is words.
    marked('0.4', `<p data-box="soloLoop">${marked('0.4.0', 'Solo')}</p>`),
    // A Fragment of elements.
    marked('0.5', `<div data-box="fragmentRow">${marked('0.5.0', tile('0.5.0.0', 'first') + tile('0.5.0.1', 'second'))}</div>`),
    // An empty Fragment.
    marked('0.6', `<p data-box="emptyHolder">${marked('0.6.0', '')}</p>`),
    // A loop inside a Fragment, one item of words.
    marked('0.7', `<p data-box="loopInFragment">${marked('0.7.0', marked('0.7.0.0', 'Looped'))}</p>`),
    // set:html that writes an element.
    marked('0.8', `<p data-box="htmlHolder">${marked('0.8.0', '<b data-box="bold">Bold</b>')}</p>`),
    // A Paragraph that renders its slot to a string and strips the comments (Lumos's slotContent): the Fragment's
    // markers are gone and its words are bare text in the Paragraph's element.
    marked('0.9', `<p data-box="stripped">Stripped words</p>`),
  ].join('')}</section>`,
)}</body>`;

// The editor's Fragments and loops: every holder above, never the text node 0.1.0.
const HOLDERS = ['0.0.0', '0.2.0', '0.2.0.0', '0.3.0', '0.3.0.0', '0.4.0', '0.5.0', '0.6.0', '0.7.0', '0.7.0.0', '0.8.0', '0.9.0'];

// [left, top, width, height].
const BOXES = {
  section: [0, 0, 1000, 1100],
  stripped: [0, 900, 1000, 100],
  para: [0, 0, 1000, 100],
  block: [0, 100, 1000, 100],
  blockTile: [400, 120, 100, 50],
  nested: [0, 200, 1000, 100],
  loopFragments: [0, 300, 1000, 100],
  soloLoop: [0, 400, 1000, 100],
  fragmentRow: [0, 500, 1000, 100],
  first: [20, 520, 100, 50],
  second: [200, 520, 100, 50],
  emptyHolder: [0, 600, 1000, 100],
  loopInFragment: [0, 700, 1000, 100],
  htmlHolder: [0, 800, 1000, 100],
  bold: [20, 820, 60, 30],
};

// The lines each run of words draws, by its words. The Paragraph's words wrap
// onto a short second line.
const LINES = {
  'Fragment words': [
    [20, 20, 400, 30],
    [20, 50, 200, 30],
  ],
  'Plain words': [[20, 120, 200, 30]],
  'Nested words': [[20, 220, 300, 30]],
  'Item one': [[20, 320, 100, 30]],
  'Item two': [[200, 320, 100, 30]],
  Solo: [[20, 420, 100, 30]],
  Looped: [[20, 720, 100, 30]],
  Bold: [[20, 820, 60, 30]],
  'Stripped words': [[20, 920, 300, 30]],
};

const rectOf = ([x, y, width, height]) => ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height });

async function openPage({ holders }) {
  const dom = new JSDOM(PAGE, { url: 'http://localhost:4321/#avb-design', pretendToBeVisual: true });
  const { window } = dom;
  const measured = (name) => rectOf(BOXES[name] ?? [0, 0, 0, 0]);
  window.Element.prototype.getBoundingClientRect = function () {
    return measured(this.getAttribute('data-box'));
  };
  // A range is asked about one text node: selectNodeContents(text) starts in it, selectNode(text) just before it.
  const textOf = (range) => (range.startContainer.nodeType === 3 ? range.startContainer : range.startContainer.childNodes[range.startOffset]);
  const linesOf = (range) => (LINES[textOf(range)?.textContent?.trim() ?? ''] ?? []).map(rectOf);
  window.Range.prototype.getClientRects = function () {
    return linesOf(this);
  };
  window.Range.prototype.getBoundingClientRect = function () {
    const lines = linesOf(this);
    if (lines.length === 0) {
      return rectOf([0, 0, 0, 0]);
    }
    const left = Math.min(...lines.map((line) => line.left));
    const top = Math.min(...lines.map((line) => line.top));
    const right = Math.max(...lines.map((line) => line.right));
    const bottom = Math.max(...lines.map((line) => line.bottom));
    return rectOf([left, top, right - left, bottom - top]);
  };
  window.focus = () => {};
  // No hit testing in jsdom: the deepest element whose stated box holds the point (words are never an answer).
  window.document.elementFromPoint = (x, y) => {
    let found;
    for (const element of window.document.querySelectorAll('[data-box]')) {
      const area = measured(element.getAttribute('data-box'));
      if (x >= area.left && x <= area.right && y >= area.top && y <= area.bottom) {
        found = found === undefined || found.contains(element) ? element : found;
      }
    }
    return found;
  };
  for (const name of ['window', 'document', 'location', 'navigator', 'MutationObserver', 'Element', 'Node', 'MouseEvent']) {
    global[name] = name === 'window' ? window : window[name];
  }
  global.requestAnimationFrame = window.requestAnimationFrame.bind(window);
  const sent = [];
  window.parent = { postMessage: (message) => sent.push(message) };
  const electron = {
    contextBridge: { exposeInMainWorld: () => {} },
    ipcRenderer: { on: () => {}, send: () => {}, invoke: async () => {} },
    webUtils: {},
  };
  const realRequire = Module.prototype.require;
  Module.prototype.require = function (id) {
    return id === 'electron' ? electron : realRequire.apply(this, arguments);
  };
  process.isMainFrame = false;
  // A fresh copy each time, so each page starts with the holders it is told and nothing a page before it was told.
  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(repoPath('dist/electron/preload/'))) {
      delete require.cache[key];
    }
  }
  require(repoPath('dist/electron/preload/preload.js'));
  Module.prototype.require = realRequire;
  const post = (data) => {
    const event = new window.MessageEvent('message', { data });
    Object.defineProperty(event, 'source', { value: window.parent });
    window.dispatchEvent(event);
  };
  // One event at a point, and the message the frame answered it with.
  const fire = (type, reply, x, y) => {
    sent.length = 0;
    const target = window.document.elementFromPoint(x, y);
    target.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }));
    return sent.find((message) => message.type === reply);
  };
  const track = () => post({ type: 'avb:track', paths: ['0'], scope: '', focus: '', focusOcc: 0, ...(holders === undefined ? {} : { wordHolders: holders }) });
  // The preload starts on a timer of its own: track until the frame answers a click on the section with its path.
  await waitFor({
    what: 'the frame to select on click',
    read: () => {
      post({ type: 'avb:design', on: true });
      track();
      return fire('click', 'avb:click-node', 500, 1050)?.path;
    },
    until: (path) => path === '0',
  });
  return {
    window,
    click: (x, y) => {
      const { path, occurrence } = fire('click', 'avb:click-node', x, y);
      return { path, occurrence };
    },
    context: (x, y) => fire('contextmenu', 'avb:context-node', x, y),
    open: (x, y) => fire('dblclick', 'avb:open-node', x, y),
    // Leaving first: hover only speaks when the answer changes.
    hover: (x, y) => {
      window.document.documentElement.dispatchEvent(new window.MouseEvent('mouseleave'));
      return fire('mousemove', 'avb:hover-node', x, y);
    },
  };
}

test('words a Fragment or a loop renders select it, by the loop rule', async (route) => {
  const page = await openPage({ holders: HOLDERS });
  const clicked = (x, y) => page.click(x, y).path;

  await route.test('a Fragment of words: its words select it, the rest of the Paragraph is the Paragraph', () => {
    assert.deepEqual(page.click(100, 35), { path: '0.0.0', occurrence: 0 }, 'on the first line');
    assert.equal(clicked(100, 65), '0.0.0', 'on the short second line');
    assert.equal(clicked(500, 65), '0.0', 'beside the short second line');
    assert.equal(clicked(100, 90), '0.0', 'below the words');
  });

  await route.test('a text node beside a block sibling stays its element’s', () => {
    assert.equal(clicked(50, 130), '0.1');
    assert.equal(clicked(450, 140), '0.1.1', 'the sibling is itself');
  });

  await route.test('a Fragment inside a Fragment: the same box goes to the outer one', () => {
    assert.equal(clicked(100, 235), '0.2.0');
    assert.equal(clicked(500, 235), '0.2');
  });

  await route.test('a loop of Fragments: each item’s words are that copy, the space between is the loop', () => {
    assert.deepEqual(page.click(50, 335), { path: '0.3.0.0', occurrence: 0 });
    assert.deepEqual(page.click(250, 335), { path: '0.3.0.0', occurrence: 1 });
    assert.equal(clicked(150, 335), '0.3.0', 'between the items');
    assert.equal(clicked(500, 335), '0.3', 'past the last item');
  });

  await route.test('a loop of one item of words: its words select the loop', () => {
    assert.equal(clicked(50, 435), '0.4.0');
    assert.equal(clicked(500, 435), '0.4');
  });

  await route.test('a Fragment of elements: an element is itself, the space between is the Fragment', () => {
    assert.equal(clicked(50, 540), '0.5.0.0');
    assert.equal(clicked(250, 540), '0.5.0.1');
    assert.equal(clicked(150, 540), '0.5.0');
    assert.equal(clicked(500, 540), '0.5');
  });

  await route.test('an empty Fragment has nothing to click', () => {
    assert.equal(clicked(50, 620), '0.6');
    assert.equal(page.hover(50, 620).path, '0.6');
  });

  await route.test('a loop inside a Fragment: the same box goes to the Fragment', () => {
    assert.equal(clicked(50, 735), '0.7.0');
  });

  await route.test('an element set:html writes is the Fragment’s', () => {
    assert.equal(clicked(50, 835), '0.8.0');
  });

  await route.test('a Fragment whose markers a component stripped: its words still select it', () => {
    assert.deepEqual(page.click(50, 935), { path: '0.9.0', occurrence: 0 });
    assert.equal(clicked(500, 935), '0.9', 'beside the words');
    assert.equal(page.hover(50, 935).path, '0.9.0');
  });

  await route.test('hover, right-click and double-click resolve the same way', () => {
    assert.equal(page.hover(100, 35).path, '0.0.0');
    assert.equal(page.hover(500, 65).path, '0.0');
    assert.equal(page.hover(250, 335).occurrence, 1);
    assert.equal(page.context(100, 35).path, '0.0.0');
    assert.equal(page.context(50, 130).path, '0.1');
    assert.equal(page.open(100, 35).path, '0.0.0');
    assert.equal(page.open(50, 435).path, '0.4.0');
  });
  page.window.close();
});

test('words whose holder the editor did not name stay their element’s', async () => {
  const page = await openPage({ holders: undefined });
  assert.equal(page.click(100, 35).path, '0.0', 'a Fragment of words');
  assert.equal(page.click(50, 435).path, '0.4', 'a loop of one item');
  assert.equal(page.click(150, 335).path, '0.3.0', 'the space between two items is still the loop');
  assert.equal(page.click(50, 935).path, '0.9', 'a Fragment whose markers were stripped');
  page.window.close();
});
