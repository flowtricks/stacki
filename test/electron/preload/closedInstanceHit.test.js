// Goal: on the component canvas every instance is shown closed, so the hover outline and the tag over it describe one
// node: the instance, wherever in it the pointer is. The owner's report, on a Content Wrapper canvas: over the words the
// outline was the whole instance (right), but over the image in its second column it hugged the image, still tagged
// "ContentWrapper". The image's element carries its own page path (Lumos's Img spreads the marker attribute the page
// writes on slot content, which survives the slot being rendered to a string with its comments stripped), so the frame
// named the image, sent the image's boxes, and the editor showed that path as the instance with those boxes. A frame
// told which nodes are closed (`avb:track` closed) now names anything inside one as that node, with its own boxes.
// Method: the built preload over a jsdom page marked as the serializer marks it, every box stated and elementFromPoint
// answering from the boxes, as fragmentWordsHit.test.js does. It reads what hover, click, right click and double click
// report over the words, the image and the space between columns, with the instance closed and (the negative space)
// without: there the image is still its own node, as on any page.
const assert = require('node:assert/strict');
const Module = require('node:module');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');
const { waitFor } = require('../../helpers/waitFor.js');

const marked = (nodePath, html) => `<!--avb-s:${nodePath}-->${html}<!--avb-e:${nodePath}-->`;

// A frame box around a Content Wrapper instance (0.0): its own elements belong to the component's file, its slot
// content (a Heading's words, an Img) lost its markers, and the image keeps its page path as an attribute.
const PAGE = `<!doctype html><body>${marked(
  '0',
  `<section data-box="frame">${marked(
    '0.0',
    '<div data-box="instance" data-avb-p="src/components/wrapper/ContentWrapper.astro|0">' +
      '<div data-box="column1"><h2 data-box="heading">Lorem ipsum</h2></div>' +
      '<div data-box="column2"><img data-box="image" data-avb-p="0.0.3" alt=""></div>' +
      '</div>',
  )}</section>`,
)}</body>`;

// [left, top, width, height].
const BOXES = {
  frame: [0, 0, 1000, 1000],
  instance: [32, 32, 900, 800],
  column1: [32, 32, 900, 200],
  heading: [32, 32, 600, 60],
  column2: [32, 264, 900, 568],
  image: [32, 264, 900, 568],
};

const rectOf = ([x, y, width, height]) => ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height });

async function openPage({ closed }) {
  const dom = new JSDOM(PAGE, { url: 'http://localhost:4321/#avb-design', pretendToBeVisual: true });
  const { window } = dom;
  const measured = (name) => rectOf(BOXES[name] ?? [0, 0, 0, 0]);
  window.Element.prototype.getBoundingClientRect = function () {
    return measured(this.getAttribute('data-box'));
  };
  window.Element.prototype.getClientRects = function () {
    return [measured(this.getAttribute('data-box'))];
  };
  window.Range.prototype.getClientRects = () => [];
  window.Range.prototype.getBoundingClientRect = () => rectOf([0, 0, 0, 0]);
  window.focus = () => {};
  // No hit testing in jsdom: the deepest element whose stated box holds the point.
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
  // A fresh copy each time, so each page starts with only what it is told.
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
  const fire = (type, reply, x, y) => {
    sent.length = 0;
    const target = window.document.elementFromPoint(x, y);
    target.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }));
    return sent.find((message) => message.type === reply);
  };
  const track = () => post({ type: 'avb:track', paths: ['0', '0.0'], scope: '', focus: '', focusOcc: 0, ...(closed === undefined ? {} : { closed }) });
  // The preload starts on a timer of its own: track until the frame answers a click on the frame box with its path.
  await waitFor({
    what: 'the frame to select on click',
    read: () => {
      post({ type: 'avb:design', on: true });
      track();
      return fire('click', 'avb:click-node', 990, 990)?.path;
    },
    until: (path) => path === '0',
  });
  return {
    click: (x, y) => fire('click', 'avb:click-node', x, y),
    context: (x, y) => fire('contextmenu', 'avb:context-node', x, y),
    open: (x, y) => fire('dblclick', 'avb:open-node', x, y),
    // Leaving first: hover only speaks when the answer changes.
    hover: (x, y) => {
      window.document.documentElement.dispatchEvent(new window.MouseEvent('mouseleave'));
      return fire('mousemove', 'avb:hover-node', x, y);
    },
  };
}

// Boxes as the frame sends them: x, y, width, height.
const boxOf = (message) => (message?.boxes ?? []).map((box) => [box.x, box.y, box.w, box.h]);

test('inside a closed instance the hover, its boxes and the click all name the instance', async (route) => {
  const page = await openPage({ closed: ['0.0'] });
  const whole = [BOXES.instance];

  await route.test('over the words: the instance, with its own box', () => {
    const hover = page.hover(200, 60);
    assert.equal(hover.path, '0.0');
    assert.deepEqual(boxOf(hover), whole);
  });

  await route.test('over the image: the instance and its box, never the image’s', () => {
    const hover = page.hover(400, 500);
    assert.equal(hover.path, '0.0', 'the tag names the instance');
    assert.deepEqual(boxOf(hover), whole, 'and the outline is the instance’s whole box');
    assert.equal(page.click(400, 500).path, '0.0', 'a click selects the instance');
    assert.equal(page.context(400, 500).path, '0.0', 'a right click names it');
    assert.equal(page.click(400, 500).occurrence, 0);
  });

  await route.test('outside the instance nothing changes: the frame box is itself', () => {
    assert.equal(page.hover(980, 980).path, '0');
    assert.equal(page.click(980, 980).path, '0');
  });
});

test('with nothing closed, the image is its own node, as on any page', async () => {
  const page = await openPage({ closed: undefined });
  const hover = page.hover(400, 500);
  assert.equal(hover.path, '0.0.3');
  assert.deepEqual(boxOf(hover), [BOXES.image]);
});
