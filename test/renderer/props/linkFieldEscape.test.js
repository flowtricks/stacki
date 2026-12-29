// Goal: Escape in the link field over selected words closes that field and nothing else. In Studio the same press went on to
// the window, whose Escape leaves the component that is open for editing.
// Method: the real link field mounted beside Studio's real "leave the component" hook in JSDOM, and real keydown events: one
// in the field, then one on the page, which must still leave.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const { outputFiles } = buildSync({
  stdin: {
    contents: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { flushSync } from 'react-dom';
      import { RichLinkField } from './src/features/props/RichFormatButtons';
      import { useComponentBack } from './studio/src/features/project/useComponentBack';
      function Host({ heard }) {
        useComponentBack(true, () => heard.push('left the component'));
        return <RichLinkField value="" onChange={() => {}} onApply={() => heard.push('applied')} onCancel={() => heard.push('field closed')} />;
      }
      globalThis.mount = (element, heard) => {
        const root = createRoot(element);
        flushSync(() => root.render(<Host heard={heard} />));
        return () => root.unmount();
      };
    `,
    resolveDir: repoPath('.'),
    loader: 'tsx',
  },
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'iife',
  jsx: 'automatic',
  logLevel: 'silent',
  // Studio keeps its own copy of React; one page has one.
  alias: { react: repoPath('node_modules/react'), 'react-dom': repoPath('node_modules/react-dom') },
  loader: { '.css': 'empty' },
  define: { 'process.env.NODE_ENV': '"production"' },
});

test('Escape in the link field closes the field; the next one leaves the component', (context) => {
  const { window } = new JSDOM('<!doctype html><div id="root"></div>', { runScripts: 'outside-only', pretendToBeVisual: true });
  window.eval(outputFiles[0].text);
  const heard = [];
  const unmount = window.mount(window.document.getElementById('root'), heard);
  context.after(() => {
    unmount();
    window.close();
  });
  const press = (element) => element.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  press(window.document.querySelector('input'));
  assert.deepEqual(heard, ['field closed']);
  press(window.document.body);
  assert.deepEqual(heard, ['field closed', 'left the component']);
});
