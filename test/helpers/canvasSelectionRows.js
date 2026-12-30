// The table test/electron/app/canvasSelection.test.js runs: one row for each behaviour docs/canvas-selection.md names. A row starts with
// nothing picked, then lists what the person does and what the canvas must show after it.
//
// A step is [verb, ...arguments]. `at` is a point of the named element as fractions of its box (past 1 is below it).
//   ['click' | 'doubleClick' | 'hover', element, at?]
//   ['pressAndDrift', element]        a press that moves two pixels before it lifts
//   ['tree', label]                   a click on a Navigator row
//   ['type', words]                   the keyboard
//   ['menu', 'undo']                  the Edit menu
//   ['saved', words]                  waits for the file and the canvas to hold the words
//   ['reverted', words]               waits for the file and the canvas to hold them no longer
//   ['shows', outlines]               every outline and name chip on the canvas, exactly
//   ['editing', words]                the words an editor is open on ('' for no editor)
//   ['unwritten', pattern]            the page's source must not match
//   ['written', pattern]              the page's source must match
//   ['says', pattern]                 the app says this somewhere on screen
//   ['dashes', count]                 dashed marks drawn in the page
//
// An outline reads `<sel|hover> <element> [<chip>] <component|page> <look>`; the looks are words (text inside a closed
// component), resting and body-hover (the component around picked words) and plain (an ordinary outline).

// A chip of '-' is no chip of the words' own: their corner is within a chip's height of the component's, whose chip wins.
const words = (card, part, component = 'FeatureCard', chip = `.${part}`) => [
  `sel ${card} [${component}] component resting`,
  `sel ${card}.${part} [${chip}] component words`,
];
const hoverWords = (card, part, chip = `.${part}`) => `hover ${card}.${part} [${chip}] component words`;
const only = (card, component = 'FeatureCard') => [`sel ${card} [${component}] component plain`];

const ROWS = [
  {
    id: 'sibling-below-and-above',
    steps: [
      ['click', 'plain.heading'],
      ['shows', words('plain', 'heading')],
      ['click', 'plain.text'],
      ['shows', words('plain', 'text')],
      ['click', 'plain.heading'],
      ['shows', words('plain', 'heading')],
    ],
  },
  {
    id: 'hovered-sibling-is-what-a-click-selects',
    steps: [
      ['click', 'plain.heading'],
      ['hover', 'plain.text'],
      ['shows', [...words('plain', 'heading'), hoverWords('plain', 'text')]],
      ['click', 'plain.text'],
      ['shows', words('plain', 'text')],
    ],
  },
  {
    id: 'blank-space-inside-the-text-box',
    steps: [
      ['click', 'plain.heading'],
      ['click', 'plain.text', [0.97, 0.9]],
      ['shows', words('plain', 'text')],
    ],
  },
  {
    id: 'component-body-drops-the-words',
    steps: [
      ['click', 'plain.text'],
      ['click', 'plain.icon', [0.5, 0.5]],
      ['shows', only('plain')],
      ['click', 'plain.heading'],
      ['shows', words('plain', 'heading')],
    ],
  },
  {
    id: 'leaving-the-component-forgets-the-words',
    steps: [
      ['click', 'plain.text'],
      ['click', 'typed.icon', [0.5, 0.5]],
      ['shows', only('typed')],
      ['click', 'plain.icon', [0.5, 0.5]],
      ['shows', only('plain')],
    ],
  },
  {
    id: 'press-that-drifts-still-selects',
    steps: [
      ['click', 'plain.heading'],
      ['pressAndDrift', 'plain.text'],
      ['shows', words('plain', 'text')],
    ],
  },
  {
    id: 'double-click-edits-and-a-click-moves-to-the-sibling',
    steps: [
      ['click', 'plain.heading'],
      ['doubleClick', 'plain.heading'],
      ['editing', 'Global'],
      ['click', 'plain.text'],
      ['shows', words('plain', 'text')],
      ['editing', ''],
      ['written', /title="Global"/],
    ],
  },
  {
    // The owner's report: typing in the heading saves it, and the save rebuilt the catalog after the click.
    id: 'sibling-after-typing-in-the-heading',
    steps: [
      ['click', 'typed.heading'],
      ['doubleClick', 'typed.heading'],
      ['type', 'New '],
      ['click', 'typed.text'],
      ['saved', 'New '],
      ['shows', words('typed', 'text')],
      ['editing', ''],
      ['menu', 'undo'],
      ['reverted', 'New '],
      ['shows', words('typed', 'text')],
    ],
  },
  {
    id: 'literal-props-in-a-composed-card',
    steps: [
      ['click', 'composed.heading'],
      ['shows', words('composed', 'heading', 'ComposedCard', '-')],
      ['click', 'composed.text'],
      ['shows', words('composed', 'text', 'ComposedCard', 'TextParagraph')],
      ['click', 'composed.heading'],
      ['shows', words('composed', 'heading', 'ComposedCard', '-')],
      ['doubleClick', 'composed.heading'],
      ['editing', 'Composed'],
    ],
  },
  {
    id: 'composed-card-sibling-after-typing',
    steps: [
      ['click', 'retyped.heading'],
      ['doubleClick', 'retyped.heading'],
      ['type', 'Fresh '],
      ['click', 'retyped.text'],
      ['saved', 'Fresh '],
      ['shows', words('retyped', 'text', 'ComposedCard', 'TextParagraph')],
    ],
  },
  {
    id: 'words-spilling-below-their-box',
    steps: [
      ['click', 'spill.heading'],
      ['hover', 'spill.text', [0.2, 2.5]],
      ['shows', [...words('spill', 'heading', 'SpillCard', '-'), hoverWords('spill', 'text')]],
      ['click', 'spill.text', [0.2, 2.5]],
      ['shows', words('spill', 'text', 'SpillCard')],
    ],
  },
  {
    id: 'clipped-away-lines-are-not-words',
    steps: [
      ['click', 'clipped.heading'],
      ['click', 'clipped.text', [0.2, 2.5]],
      ['shows', only('clipped', 'SpillCard')],
    ],
  },
  {
    id: 'overlapping-boxes-give-the-words-on-top',
    steps: [
      ['click', 'overlap.heading', [0.15, 0.2]],
      ['shows', words('overlap', 'heading', 'OverlapCard', '-')],
      ['click', 'overlap.text', [0.15, 0.2]],
      ['shows', words('overlap', 'text', 'OverlapCard')],
    ],
  },
  {
    id: 'words-under-a-stretched-link',
    steps: [
      ['click', 'linked.heading'],
      ['shows', words('linked', 'heading', 'LinkCard', '-')],
      ['click', 'linked.text'],
      ['shows', words('linked', 'text', 'LinkCard')],
      ['doubleClick', 'linked.text'],
      ['editing', 'Words under a stretched link'],
    ],
  },
  {
    id: 'words-the-component-writes-select-the-component',
    steps: [
      ['click', 'own.heading'],
      ['click', 'own.text'],
      ['shows', only('own', 'OwnWordsCard')],
    ],
  },
  {
    id: 'outermost-element-selects-the-component',
    steps: [
      ['click', 'paragraph'],
      ['shows', only('paragraph', 'TextParagraph')],
    ],
  },
  {
    id: 'slot-elements-are-the-pages-own-nodes',
    steps: [
      ['click', 'slot.heading'],
      ['shows', ['sel slot.heading [.heading] page plain']],
      ['click', 'slot.text'],
      ['shows', ['sel slot.text [.text] page plain']],
    ],
  },
  {
    id: 'nested-inside-another-component',
    steps: [
      ['click', 'nested.heading'],
      ['shows', words('nested', 'heading')],
      ['click', 'nested.text'],
      ['shows', words('nested', 'text')],
    ],
  },
  {
    id: 'loop-copies-pick-in-the-copy-clicked',
    steps: [
      ['click', 'loop1.heading'],
      ['shows', words('loop1', 'heading')],
      ['dashes', 1],
      ['click', 'loop2.text'],
      ['shows', words('loop2', 'text')],
      ['dashes', 1],
      ['click', 'loop1.text'],
      ['shows', words('loop1', 'text')],
    ],
  },
  {
    // The selected card keeps its dashes; the pointer on another copy's words is that card's own hover, editable or read only.
    id: 'loop-copy-not-selected-hovers-as-its-card',
    steps: [
      ['click', 'shared1', [0.5, 0.97]],
      ['shows', only('shared1')],
      ['dashes', 2],
      ['hover', 'shared2.heading'],
      ['shows', [...only('shared1'), 'hover shared2 [FeatureCard] component plain']],
      ['hover', 'shared2.text'],
      ['shows', [...only('shared1'), 'hover shared2 [FeatureCard] component plain']],
      ['dashes', 2],
      ['hover', 'shared1.heading'],
      ['shows', [...only('shared1'), hoverWords('shared1', 'heading')]],
    ],
  },
  {
    id: 'loop-sibling-after-typing',
    steps: [
      ['click', 'loop1.heading'],
      ['doubleClick', 'loop1.heading'],
      ['type', 'Looped '],
      ['click', 'loop1.text'],
      ['saved', 'Looped '],
      ['shows', words('loop1', 'text')],
    ],
  },
  {
    // A card an IIFE returns (a Code block's markup) is the page's own: its words select and edit, and the function's
    // code is never written.
    id: 'markup-a-function-draws-selects-and-edits',
    steps: [
      ['click', 'computed.heading'],
      ['shows', words('computed', 'heading')],
      ['click', 'computed.text'],
      ['shows', words('computed', 'text')],
      ['click', 'computed.heading'],
      ['doubleClick', 'computed.heading'],
      ['type', 'Coded '],
      ['click', 'computed.text'],
      ['saved', 'Coded '],
      ['shows', words('computed', 'text')],
      [
        'written',
        /\n {8}const tone = 'calm';\n {8}return <FeatureCard title="[^"]*Coded [^"]*" body=\{`Words drawn by \$\{tone\} code`\} \/>;\n {6}\}\)\(\)\}/,
      ],
      ['menu', 'undo'],
      ['reverted', 'Coded '],
    ],
  },
  {
    id: 'read-only-text-selects-with-one-click',
    steps: [
      ['click', 'shared1.heading'],
      ['click', 'shared1.text'],
      ['shows', words('shared1', 'text')],
      ['click', 'shared2.text'],
      ['shows', words('shared2', 'text')],
    ],
  },
  {
    id: 'read-only-double-click-explains-and-writes-nothing',
    steps: [
      ['click', 'shared1.text'],
      ['doubleClick', 'shared1.text'],
      ['says', /not changed from here/],
      ['editing', ''],
      ['written', /const lorem = 'Lorem ipsum dolor sit amet';/],
    ],
  },
  {
    // The same save, with a read-only sibling in a loop: the app also selects nothing for a moment here.
    id: 'read-only-sibling-after-typing',
    steps: [
      ['click', 'shared1.heading'],
      ['doubleClick', 'shared1.heading'],
      ['type', 'Far '],
      ['click', 'shared1.text'],
      ['saved', 'Far '],
      ['shows', words('shared1', 'text')],
    ],
  },
  {
    id: 'navigator-then-canvas',
    steps: [
      ['click', 'plain.text'],
      ['shows', words('plain', 'text')],
      ['tree', '.grid'],
      ['dashes', 0],
      ['click', 'plain.heading'],
      ['shows', words('plain', 'heading')],
    ],
  },
];

module.exports = { ROWS };
