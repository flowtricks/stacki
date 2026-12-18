// The boxes a hovered node draws on the canvas.
//
//   node test/renderer/preview/outlines.test.js
//
// Hovering a section in the navigator turned the whole page bright green,
// while hovering the same section on the page looked right. The difference is
// how many boxes get drawn: a hover on the page means the copy under the
// pointer, one box; a hover in the navigator means the node, every copy.
//
// And the copies were not copies. Every patch of the page collects its markers
// again, and the runs collected last time were kept — so after fourteen edits
// one section was fourteen identical boxes on the same pixels. The fill is
// translucent, and 14% painted fourteen times is 88%: a green wash over
// everything inside it, which is what the screenshot measured — the app's
// green at α 0.88 over a page you could no longer read.
//
// So two things are checked here: that the page stops reporting one place as
// many, and that the overlay would not stack them even if it did.

const fs = require('fs');
const path = require('path');
const Module = require('module');
const { repoPath } = require('../../helpers/sources.js');

const failures = [];
let checked = 0;
const check = (what, condition, detail) => {
  checked++;
  if (!condition) {
    failures.push(`  ${what}${detail ? `\n    ${detail}` : ''}`);
  }
};

const box = (x, y, width, height) => ({ x, y, w: width, h: height });
// What a stack of translucent fills comes to, so the numbers here are the ones
// that were on the screen rather than a count of divs.
const stacked = (layers, opacity = 0.14) => 1 - (1 - opacity) ** layers;

(async () => {
  const esbuild = require('esbuild');
  const buildDirectory = repoPath('node_modules/.stacki-test');
  fs.mkdirSync(buildDirectory, { recursive: true });
  const bundlePath = path.join(buildDirectory, 'outline-boxes.bundle.js');
  await esbuild.build({
    entryPoints: [repoPath('src/features/preview/outlineBoxes.ts')],
    outfile: bundlePath,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    logLevel: 'silent',
  });
  const { loopChildPaths, onePerPlace, outlineBoxPath, unionBox } = require(bundlePath);

  check('a map uses its first child outline box', outlineBoxPath('0.2.1', 'map') === '0.2.1.0');
  check('a component map stays in its namespace', outlineBoxPath('src/Card.astro|0.2.1', 'map') === 'src/Card.astro|0.2.1.0');
  check('a map at the top of a page still has a box', outlineBoxPath('0', 'map') === '0.0');
  check('a root map in a component still has a box', outlineBoxPath('src/Card.astro|0', 'map') === 'src/Card.astro|0.0');
  let emptyPath = '';
  try {
    outlineBoxPath('', 'map');
  } catch (error) {
    emptyPath = String(error);
  }
  check('an empty path is a bug', emptyPath.includes('outlineBoxPath: path must not be empty'), emptyPath);
  check('ordinary elements keep their box', outlineBoxPath('0.2.1', 'element') === '0.2.1');

  // --- a loop is every item ---------------------------------------------------
  // Selecting a loop outlined only its first item, which read as that item
  // selected. A loop's box wraps every copy of every child it renders.
  const loopItems = [box(0, 0, 1200, 900), box(0, 900, 1200, 900), box(0, 1800, 1200, 900)];
  const wrapped = unionBox(loopItems);
  check('a loop wraps all its items', JSON.stringify(wrapped) === JSON.stringify(box(0, 0, 1200, 2700)), JSON.stringify(wrapped));
  check('a loop with nothing rendered has no box', unionBox([]) === undefined);
  check('an unsized copy does not stretch the loop', JSON.stringify(unionBox([box(0, 0, 0, 0), box(10, 10, 5, 5)])) === JSON.stringify(box(10, 10, 5, 5)));
  check('a loop measures each child', JSON.stringify(loopChildPaths('0.2', 2)) === JSON.stringify(['0.2.0', '0.2.1']));
  check('an empty loop still measures its first slot', JSON.stringify(loopChildPaths('0.2', 0)) === JSON.stringify(['0.2.0']));
  let badCount = '';
  try {
    loopChildPaths('0', 1.5);
  } catch (error) {
    badCount = String(error);
  }
  check('a fractional child count is a bug', badCount.includes('a child count is a whole number'), badCount);

  // --- one box per place -----------------------------------------------------
  const hero = box(0, 100, 1200, 800);
  const fourteen = () => Array.from({ length: 14 }, () => ({ ...hero }));
  check('one box is one box', onePerPlace([hero]).length === 1);
  check('the same box reported fourteen times is one box', onePerPlace(fourteen()).length === 1, `${onePerPlace(fourteen()).length} boxes`);
  check(
    'so the fill stays the fill',
    Math.abs(stacked(onePerPlace(fourteen()).length) - 0.14) < 1e-9,
    `the page would be ${Math.round(stacked(14) * 100)}% green`,
  );
  check('a box a rounding error off is still the same place', onePerPlace([hero, box(0.4, 100.2, 1199.7, 799.6)]).length === 1);
  check('a box inside another is covered by it', onePerPlace([hero, box(40, 200, 300, 100)]).length === 1);

  // A loop renders its child once per item: separate places, all of them
  // labelled, none of them inside another.
  const items = [box(0, 0, 300, 200), box(0, 220, 300, 200), box(0, 440, 300, 200)];
  check('every copy in a loop keeps its box', onePerPlace(items).length === 3);
  check(
    'in the order they are on the page',
    onePerPlace(items)
      .map((box) => box.y)
      .join(',') === '0,220,440',
    onePerPlace(items)
      .map((box) => box.y)
      .join(','),
  );
  check('and duplicates among them collapse without taking the rest', onePerPlace([items[0], { ...items[0] }, items[1]]).length === 2);
  check('two boxes that merely overlap are still two boxes', onePerPlace([box(0, 0, 100, 100), box(50, 50, 100, 100)]).length === 2);
  check('an empty box is not drawn', onePerPlace([box(10, 10, 0, 0), hero]).length === 1);
  check('nothing at all is nothing', onePerPlace(undefined).length === 0);

  // A long loop on a big page: every item is kept, and the check that drops covered boxes reads
  // only the kept boxes near each one. Checking each against all before it was quadratic, 180 ms
  // per overlay render at 8,000 items. The grid lookup must agree with the brute-force answer on
  // random nested, overlapping and duplicated boxes, and grow about linearly with the count.
  const bruteForce = (boxes) => {
    const sized = boxes.filter((one) => one.w > 0 && one.h > 0);
    const order = [...sized].sort((left, right) => right.w * right.h - left.w * left.h);
    const kept = [];
    const within = (outer, inner) =>
      inner.x >= outer.x - 1 && inner.y >= outer.y - 1 && inner.x + inner.w <= outer.x + outer.w + 1 && inner.y + inner.h <= outer.y + outer.h + 1;
    for (const candidate of order) {
      if (!kept.some((keeper) => within(keeper, candidate))) {
        kept.push(candidate);
      }
    }
    return sized.filter((one) => kept.includes(one));
  };
  let seed = 7;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let round = 0; round < 40; round++) {
    const boxes = Array.from({ length: 60 }, () =>
      box(Math.floor(random() * 400), Math.floor(random() * 400), Math.floor(random() * 300), Math.floor(random() * 300)),
    );
    boxes.push({ ...boxes[0] }, box(0, 0, 2000, 2000));
    const expected = bruteForce(boxes);
    const actual = onePerPlace(boxes);
    check(
      `the grid keeps what the brute force keeps (round ${round})`,
      actual.length === expected.length && actual.every((one, index) => one === expected[index]),
    );
  }
  const loopOf = (count) => Array.from({ length: count }, (_, index) => box((index % 50) * 30, Math.floor(index / 50) * 30, 20, 20));
  // The growth is measured as work, not wall-clock time: every box reports each read of its
  // position or size, and the lookup's cost is the number of reads. Timing the two sizes failed
  // on a busy shared runner (the fastest of five runs was 1.7 ms then 48 ms, a machine that was
  // starved for the whole large batch), which says nothing about the growth; a count of reads is
  // the same on every machine and under any load, and still tells a quadratic check (each box
  // against every kept box) from a grid lookup (each box against the few near it).
  const counted = (count) => {
    let reads = 0;
    const boxes = loopOf(count).map((plain) => {
      const watched = {};
      for (const key of ['x', 'y', 'w', 'h']) {
        Object.defineProperty(watched, key, {
          enumerable: true,
          get() {
            reads++;
            return plain[key];
          },
        });
      }
      return watched;
    });
    const kept = onePerPlace(boxes).length;
    return { kept, reads };
  };
  const small = counted(2000);
  const large = counted(16000);
  check('a 16,000-item loop keeps every item', large.kept === 16000, `${large.kept} kept`);
  check('the lookup reads the boxes at all', small.reads >= 2000 * 4, `${small.reads} reads`);
  // Eight times the items: a grid lookup and its sort read about 8 to 11 times as much, a
  // quadratic check 64 times as much. 24 sits well between the two.
  check('and costs about linearly more', large.reads < small.reads * 24, `${small.reads} reads then ${large.reads} reads`);

  // --- hovering a sibling in the same loop ------------------------------------
  // A loop renders one path once per item, so the cards in it share a path and
  // differ only by which copy they are. The overlay drew no hover outline when
  // the hovered path matched the selected one — which meant that selecting one
  // card made every other card in that loop unhoverable, and nothing lit up as
  // the pointer moved across them.
  const { hoverIsSelection } = require(bundlePath);
  const at = (path, occ) => ({ path, occ });
  check('hovering the copy that is selected draws no second outline', hoverIsSelection(at('0.1', 1), at('0.1', 1)));
  check('hovering another copy of it does', !hoverIsSelection(at('0.1', 0), at('0.1', 1)), 'a sibling in the loop is unhoverable');
  check('and so does another node entirely', !hoverIsSelection(at('0.2', 0), at('0.1', 0)));
  check('the first copy is the one a selection with no occurrence means', hoverIsSelection(at('0.1', 0), { path: '0.1' }));
  // A path without an occurrence still suppresses a matching hover. Navigator
  // hover now supplies occurrence zero, leaving a different clicked copy visible.
  check('a hover without an occurrence on the selected node draws nothing extra', hoverIsSelection({ path: '0.1', occ: undefined }, at('0.1', 2)));
  check('a hover without an occurrence on another node still draws', !hoverIsSelection({ path: '0.1', occ: undefined }, at('0.2', 0)));
  check('nothing hovered is not the selection', !hoverIsSelection(undefined, at('0.1', 0)));
  check('and nothing selected leaves the hover alone', !hoverIsSelection(at('0.1', 0), undefined));

  // --- stepping within the copy you are looking at ---------------------------
  // Which copy of a looped node is selected rides beside the path, because the
  // path is identical for every copy. A canvas click says which one it means;
  // non-navigator selection nearby can keep that copy. Navigator clicks and
  // arrow keys explicitly reset to the first occurrence in previewRuntime.
  const { sameCopy } = require(bundlePath);
  check('↑ to the parent stays in the copy', sameCopy('0.1.2.0', '0.1.2'));
  check('↓ into a child does too', sameCopy('0.1.2', '0.1.2.0'));
  check('and → to a sibling', sameCopy('0.1.2', '0.1.3'));
  check('however deep it is', sameCopy('0.1.2.3.4', '0.1.2.3.5'));
  check('a jump somewhere else starts at the first copy again', !sameCopy('0.1.2.0', '0.9.0'), 'an unrelated node kept an occurrence that means nothing there');
  check('a cousin is somewhere else too', !sameCopy('0.1.2.0', '0.1.3.0'));
  check('and so is the same path in another file', !sameCopy('src/A.astro|0.1', 'src/B.astro|0.1'));
  check('within one file it still counts', sameCopy('src/A.astro|0.1.0', 'src/A.astro|0.1'));
  check('nothing selected before is not a step', !sameCopy(undefined, '0.1'));
  check('and neither is standing still', !sameCopy('0.1', '0.1'));

  // --- the overlay uses it ---------------------------------------------------
  const runtime = fs.readFileSync(repoPath('src/features/preview/previewRuntime.ts'), 'utf8');
  const overlays = fs.readFileSync(repoPath('src/features/preview/PreviewOverlays.tsx'), 'utf8');
  check('a navigator hover draws one box per place', /copiesToDraw\(all, outline\.occ\)/.test(overlays), 'the hover outlines are back to one box per run');
  check(
    'the overlay asks it rather than comparing paths',
    /!hoverIsSelection\([\s\S]{0,100}path: props\.hoverPath[\s\S]{0,100}occ: props\.hoverOcc/.test(overlays),
    'the hover outline is back to comparing paths, which a loop breaks',
  );
  check(
    'a non-navigator step within a copy keeps it',
    /if \(sameCopy\(previous, selectedPath\)\) \{[\s\S]{0,30}return;/.test(runtime),
    'nearby code-panel selection should preserve the clicked copy',
  );
  check(
    'and so does the dimming around a component being edited',
    /onePerPlace\(rects\[path\] \?\? undefined\)/.test(overlays),
    'the focus scrim stacks, so the page goes black instead of dim',
  );

  // --- what the page reports --------------------------------------------------
  // The preload's outline half runs in the preview frame, so this is that
  // frame: a document with markers in it, an electron that does nothing, and a
  // parent to post the answers to.
  const { JSDOM } = require('jsdom');
  const marked = (path, html) => `<!--avb-s:${path}-->${html}<!--avb-e:${path}-->`;
  const dom = new JSDOM(
    `<!doctype html><body>
      ${marked('0.1', '<section data-box="section"><h1 data-box="heading">Hi</h1></section>')}
      ${marked('0.2', '<article data-box="one">one</article>')}
      ${marked('0.2', '<article data-box="two">two</article>')}
      <h2 data-box="head">
        <div class="split-line"><strong data-avb-p="0.3"
          data-box="hollow"></strong> Human-centric</div>
        <div class="split-line"><strong data-avb-p="0.3"
          data-box="word">strategies</strong> to cut</div>
      </h2>
      <!-- Two copies of a component with no marker pair of its own: rendered
           into another one's slot, so the serializer can only tag it. Both carry
           the same path in the component's OWN file — inside Card they are one
           node — and one page path each. -->
      <div>
        <article data-avb-p="src/components/Card.astro|0.0.0 0.6.0" data-box="card-one">
          <span data-avb-p="src/components/Card.astro|0.0.0.1" data-box="card-one-text">a</span>
        </article>
        <article data-avb-p="src/components/Card.astro|0.0.0 0.6.1" data-box="card-two">
          <span data-avb-p="src/components/Card.astro|0.0.0.1" data-box="card-two-text">b</span>
        </article>
      </div>
      <ul data-box="links">
        ${marked('0.4.0', '<li data-box="li-one"><a data-avb-p="0.4.0.0" data-box="link-one">Instagram</a></li>')}
        ${marked('0.4.0', '<li data-box="li-two"><a data-avb-p="0.4.0.0" data-box="link-two">YouTube</a></li>')}
        ${marked('0.4.0', '<li data-box="li-three">' + '<a data-avb-p="0.4.0.0" data-box="link-three">LinkedIn</a></li>')}
      </ul>
    </body>`,
    { url: 'http://localhost:4321/#avb-design', pretendToBeVisual: true },
  );
  const { window } = dom;
  // `jsdom` lays nothing out, so every box would be zero and nothing would be
  // measurable. Each element carries the name of a box, and the boxes live here
  // — so a "style change" can move an element without touching the DOM around
  // it, which is exactly what a stylesheet does.
  const boxes = {
    section: [0, 100, 1200, 800],
    heading: [10, 120, 400, 60],
    one: [0, 900, 400, 200],
    two: [0, 1120, 400, 200],
    head: [0, 1400, 600, 120],
    // What a line splitter leaves behind: the original element, emptied. Zero
    // wide and a line tall — a box, but not a place.
    hollow: [0, 1400, 0, 50],
    word: [0, 1460, 172, 50],
    'card-one': [0, 2000, 300, 100],
    'card-one-text': [10, 2010, 200, 20],
    'card-two': [0, 2200, 300, 100],
    'card-two-text': [10, 2210, 200, 20],
    links: [0, 1600, 600, 40],
    'li-one': [0, 1600, 120, 40],
    'li-two': [130, 1600, 120, 40],
    'li-three': [260, 1600, 120, 40],
    'link-one': [0, 1600, 100, 20],
    'link-two': [130, 1600, 100, 20],
    'link-three': [260, 1600, 100, 20],
  };
  window.Element.prototype.getBoundingClientRect = function () {
    const [x, y, width, height] = boxes[this.getAttribute('data-box')] || [0, 0, 0, 0];
    return {
      x,
      y,
      width,
      height,
      left: x,
      top: y,
      right: x + width,
      bottom: y + height,
    };
  };
  const NO_BOX = { x: 0, y: 0, width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 };
  window.Range.prototype.getBoundingClientRect = () => NO_BOX;

  global.window = window;
  global.document = window.document;
  global.location = window.location;
  global.navigator = window.navigator;
  global.MutationObserver = window.MutationObserver;
  global.Element = window.Element;
  global.Node = window.Node;
  global.MouseEvent = window.MouseEvent;
  global.requestAnimationFrame = window.requestAnimationFrame.bind(window);
  // The guide's per-frame measurement calls the bare global; a frame that fires late must find it, or the run ends in a ReferenceError.
  global.getComputedStyle = window.getComputedStyle.bind(window);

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
  process.isMainFrame = false; // the preview frame, not the app's own window
  require(repoPath('dist/electron/preload/preload.js'));
  Module.prototype.require = realRequire;
  // The markers are walked when the document is done parsing, which for jsdom
  // is a turn or two after it is handed over.
  await new Promise((resolve) => setTimeout(resolve, 50));

  // Asking for a node's boxes is what the app does on every selection and
  // hover; the answer comes back on the same turn.
  const boxesFor = (nodePath) => {
    const event = new window.MessageEvent('message', {
      data: { type: 'avb:track', paths: [nodePath] },
    });
    Object.defineProperty(event, 'source', { value: window.parent });
    window.dispatchEvent(event);
    const last = sent.filter((message) => message.type === 'avb:rects').pop();
    return (last?.rects || {})[nodePath] || [];
  };
  // --- a heading a line splitter has rebuilt ---------------------------------
  // GSAP's SplitText (and every library like it) rebuilds a heading into one
  // element per line and leaves the original inline elements behind, empty. The
  // empty one still carries the path tag and still has a box — zero wide and a
  // line tall — so the node that WAS a word reported two places: a hollow one
  // and the real one. The hollow one comes first in the document, which made it
  // occurrence 0: selecting `strong` drew a 1px bar against the left edge of
  // the line instead of an outline around the word.
  {
    const boxes3 = boxesFor('0.3');
    check('the word is what gets measured', boxes3.length === 1, JSON.stringify(boxes3));
    check('and the box is the word, not a bar beside it', boxes3[0]?.w === 172 && boxes3[0]?.h === 50, JSON.stringify(boxes3[0]));
    check('at the line the word is on', boxes3[0]?.y === 1460, JSON.stringify(boxes3[0]));
  }

  // --- the second copy of something written as part of a sentence -----------
  // A link inside a list item is an inline run: markers between the words would
  // render as spaces, so the link carries its path as a tag instead. It has no
  // marker runs at all — and the click that picks one counted runs, of which
  // there are none, so every link in the list reported "the first one" and the
  // first one lit up however far down the list you clicked.
  {
    const boxes = boxesFor('0.4.0.0');
    check('each copy of the link is a box', boxes.length === 3, JSON.stringify(boxes));
    check('in the order they are down the page', boxes.map((box) => box.x).join(',') === '0,130,260', JSON.stringify(boxes.map((box) => box.x)));
    // What the click reports, from the same list the boxes came from.
    const clickOn = (box) => {
      const element = document.querySelector(`[data-box="${box}"]`);
      sent.length = 0;
      element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
      return sent.filter((message) => message.type === 'avb:click-node').pop();
    };
    const design = new window.MessageEvent('message', { data: { type: 'avb:design', on: true } });
    Object.defineProperty(design, 'source', { value: window.parent });
    window.dispatchEvent(design);

    check('clicking the first link says so', clickOn('link-one')?.occurrence === 0, JSON.stringify(clickOn('link-one')));
    check('clicking the second says the second', clickOn('link-two')?.occurrence === 1, JSON.stringify(clickOn('link-two')));
    check('and the third the third', clickOn('link-three')?.occurrence === 2, JSON.stringify(clickOn('link-three')));
    check('all of them naming the same node', clickOn('link-three')?.path === '0.4.0.0', JSON.stringify(clickOn('link-three')));
  }

  // A patch: the page is re-rendered around the nodes that are already there,
  // markers and all, and the app is told the document moved.
  const patch = (nodePath) => {
    const element = document.querySelector(nodePath === '0.1' ? 'section' : 'article');
    element.parentNode.insertBefore(document.createComment(`avb-s:${nodePath}`), element);
    element.parentNode.insertBefore(document.createComment(`avb-e:${nodePath}`), element.nextSibling);
    document.dispatchEvent(new window.Event('avb:morphed'));
  };

  check('a section is one box', boxesFor('0.1').length === 1, JSON.stringify(boxesFor('0.1')));
  check('a loop child is one box per item', boxesFor('0.2').length === 2, JSON.stringify(boxesFor('0.2')));

  patch('0.1');
  check(
    'and still one box after the page is patched',
    boxesFor('0.1').length === 1,
    `${boxesFor('0.1').length} boxes — one edit, one extra copy of the same place`,
  );
  patch('0.1');
  patch('0.1');
  check(
    'however many times it is patched',
    boxesFor('0.1').length === 1,
    `${boxesFor('0.1').length} boxes after three edits, painting the fill ${Math.round(stacked(boxesFor('0.1').length) * 100)}% over the section`,
  );
  check('the loop still has its two', boxesFor('0.2').length === 2, JSON.stringify(boxesFor('0.2')));

  // A patch that replaces the node rather than morphing it: the old run is
  // nodes that have left the document, and what is drawn is where the node is
  // now — not both.
  {
    const old = document.querySelector('section');
    const fresh = document.createElement('section');
    boxes.moved = [0, 300, 1200, 500];
    fresh.setAttribute('data-box', 'moved');
    old.parentNode.insertBefore(document.createComment('avb-s:0.1'), old);
    old.parentNode.insertBefore(fresh, old);
    old.parentNode.insertBefore(document.createComment('avb-e:0.1'), fresh.nextSibling);
    old.remove();
    document.dispatchEvent(new window.Event('avb:morphed'));
    const drawn = boxesFor('0.1');
    check('a node the page replaced is one box', drawn.length === 1, JSON.stringify(drawn));
    check('at the place it is now', drawn[0]?.y === 300, JSON.stringify(drawn));
  }

  // --- keys pressed on the page -----------------------------------------------
  // Clicking an element on the canvas puts keyboard focus inside this frame, so
  // every key after that is delivered here and the app's own listeners never
  // fire. The style panel reads Shift and Option to decide how much of the
  // spacing box a hover applies to — from the app's side, nobody was pressing
  // anything. So the frame says what it heard.
  {
    const heard = () => sent.filter((message) => message.type === 'avb:modifiers');
    sent.length = 0;
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Shift', shiftKey: true }));
    check('shift on the page is forwarded', heard().length === 1, JSON.stringify(sent));
    check('as being held', heard()[0]?.shiftKey === true, JSON.stringify(heard()[0]));

    sent.length = 0;
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'a', shiftKey: true }));
    check('and typing on does not repeat it', heard().length === 0, JSON.stringify(sent));

    sent.length = 0;
    window.dispatchEvent(new window.KeyboardEvent('keyup', { key: 'Shift', shiftKey: false, altKey: true }));
    check('letting go of it is forwarded too', heard()[0]?.shiftKey === false, JSON.stringify(heard()[0]));
    check('along with what is still held', heard()[0]?.altKey === true, JSON.stringify(heard()[0]));

    sent.length = 0;
    window.dispatchEvent(new window.Event('blur'));
    check('and losing focus holds nothing', heard()[0]?.altKey === false, JSON.stringify(heard()[0]));
  }

  // --- styling it moves it, and the outline has to move with it ---------------
  // A style edit reaches the page as CSS: the dev server swaps a <style> in
  // <head>, the element changes shape, and nothing in the body has changed at
  // all. Watching the body alone, the outline stayed where the element used to
  // be until something else asked for a measurement — which, mid-drag, is never.
  {
    // What the app last heard, with nobody asking again.
    const lastSent = () => {
      const last = sent.filter((message) => message.type === 'avb:rects').pop();
      return (last?.rects || {})['0.1']?.[0];
    };
    boxesFor('0.1'); // the app is watching this node
    // Whichever box the section is reading now (the block above replaced it).
    const key = document.querySelector('section').getAttribute('data-box');
    boxes[key] = [0, 100, 1200, 640]; // …and the padding drag just shrank it
    sent.length = 0;
    const style = document.createElement('style');
    style.textContent = '.section { padding-bottom: 2rem }';
    document.head.appendChild(style);
    await new Promise((resolve) => setTimeout(resolve, 60));
    check(
      'a stylesheet arriving re-measures the page',
      sent.some((message) => message.type === 'avb:rects'),
      'nothing was measured',
    );
    check('and the box it reports is the new one', lastSent()?.h === 640, JSON.stringify(lastSent()));

    // The same again, edited in place rather than added — HMR updates a sheet
    // it has already inserted.
    boxes[key] = [0, 100, 1200, 700];
    sent.length = 0;
    style.textContent = '.section { padding-bottom: 4rem }';
    await new Promise((resolve) => setTimeout(resolve, 60));
    check('editing a stylesheet in place re-measures too', lastSent()?.h === 700, JSON.stringify(lastSent()));

    // A change that lands after the one that caused it: the second pass is what
    // catches the layout that had not happened yet when the first one ran.
    sent.length = 0;
    style.textContent = '.section { padding-bottom: 5rem }';
    await new Promise((resolve) => setTimeout(resolve, 10));
    boxes[key] = [0, 100, 1200, 760]; // the browser gets round to it
    await new Promise((resolve) => setTimeout(resolve, 200));
    check('a layout that settles late is measured again', lastSent()?.h === 760, JSON.stringify(lastSent()));
  }

  // --- inside a component that has no marker pair -------------------------------
  //
  // Open one card and the paths inside Card mean THAT card. Both copies answer
  // to `Card.astro|0.0.0.1`, so without narrowing the outline was every copy at
  // once — on a real page 53 elements answer to a button's label, and the box
  // drawn around them was a thousand pixels tall, while the button's own root
  // reported one box per copy and lit whichever came first.
  {
    const inside = (path, focus, occ = 0) => {
      const event = new window.MessageEvent('message', {
        data: {
          type: 'avb:track',
          paths: [path],
          scope: 'src/components/Card.astro|',
          focus,
          focusOcc: occ,
        },
      });
      Object.defineProperty(event, 'source', { value: window.parent });
      window.dispatchEvent(event);
      const last = sent.filter((message) => message.type === 'avb:rects').pop();
      return (last?.rects || {})[path] || [];
    };
    const TEXT = 'src/components/Card.astro|0.0.0.1';

    const second = inside(TEXT, '0.6.1');
    check('a path inside the open card is one box', second.length === 1, JSON.stringify(second));
    check('and it is the card that was opened', second[0]?.y === 2210, JSON.stringify(second[0]));

    const first = inside(TEXT, '0.6.0');
    check('opening the other card moves it', first[0]?.y === 2010, JSON.stringify(first[0]));
    check('still one box', first.length === 1, JSON.stringify(first));

    const root = inside('src/components/Card.astro|0.0.0', '0.6.1');
    check('the component root is one box too', root.length === 1, JSON.stringify(root));
    check('around the open card', root[0]?.y === 2200 && root[0]?.h === 100, JSON.stringify(root[0]));
  }

  // --- one opened copy of a repeated component ---------------------------------
  // Opening NavLink from a header that renders it per item left the selected
  // `li` outlined on every item, because a selection with no copy of its own
  // draws one box per place. The opened copy is now the selection's copy, so
  // exactly one box is drawn; a copy past the end (the loop shrank) is the first.
  const { copiesToDraw } = require(bundlePath);
  const three = [box(0, 0, 300, 40), box(0, 60, 300, 40), box(0, 120, 300, 40)];
  const two = three.slice(0, 2);
  const ys = (boxes) => boxes.map((one) => one.y).join(',');
  check('two copies, the second opened: only the second', ys(copiesToDraw(two, 1)) === '60', ys(copiesToDraw(two, 1)));
  check('three copies, the third opened: only the third', ys(copiesToDraw(three, 2)) === '120', ys(copiesToDraw(three, 2)));
  check('three copies, the first opened: only the first', ys(copiesToDraw(three, 0)) === '0');
  check('an opened copy past the end falls back to the first', ys(copiesToDraw(two, 5)) === '0', ys(copiesToDraw(two, 5)));
  check('no recorded copy keeps one box per place', ys(copiesToDraw(three, undefined)) === '0,60,120');
  check('no copies at all draws nothing and does not crash', copiesToDraw([], 1).length === 0);
  check('one box with a copy past the end is that box', copiesToDraw([hero], 3).length === 1);
  let negativeCopy = '';
  try {
    copiesToDraw(two, -1);
  } catch (error) {
    negativeCopy = String(error);
  }
  check('a negative copy is a bug', negativeCopy.includes('an occurrence is not negative'), negativeCopy);
  let fractionalCopy = '';
  try {
    copiesToDraw(two, 0.5);
  } catch (error) {
    fractionalCopy = String(error);
  }
  check('a fractional copy is a bug', fractionalCopy.includes('an occurrence is a whole number'), fractionalCopy);

  if (failures.length) {
    console.error(`\noutlines: ${failures.length} failed, ${checked - failures.length} passed\n`);
    console.error(failures.join('\n') + '\n');
    process.exit(1);
  }
  console.log(`outlines: ${checked} passed`);
  process.exit(0);
})();
