// Settings > Keyboard shortcuts: every shortcut of the editor in one table, by group: its name, its default key and
// the person's own key. A key is recorded where it stands (src/ui/ShortcutRecorder.tsx) and works at once, in the
// canvas, the tooltips and the application menu alike. A key something else holds is refused with the holder's name
// rather than swapped: a swap would silently move the other shortcut. The keys are kept per person on this computer
// (src/lib/shortcuts/shortcutStore.ts), not in the project.
import { useState } from 'react';
import {
  chordFits,
  chordHolder,
  chordLabel,
  chordOfPress,
  editorShortcut,
  EDITOR_SHORTCUTS,
  type CustomShortcuts,
  type EditorShortcutId,
} from '../../../shared/properties/editorShortcuts';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { SETTINGS_VIEW_TITLE_KEYS } from '../../lib/settingsSections';
import { currentDesktopPlatform } from '../../lib/shortcutLabel';
import { resetCustomShortcuts, setCustomShortcut, useCustomShortcuts } from '../../lib/shortcuts/shortcutStore';
import { SearchField } from '../../ui/SearchField';
import { ShortcutRecorder } from '../../ui/ShortcutRecorder';
import './shortcutsSettings.css';

const NAMES: Readonly<Record<EditorShortcutId, MessageKey>> = {
  'panel.elements': 'rail.elements',
  'panel.pages': 'rail.pages',
  'panel.navigator': 'rail.navigator',
  'panel.assets': 'rail.assets',
  'panel.cms': 'rail.cms',
  'panel.variables': 'rail.variables',
  'panel.history': 'rail.history',
  'panel.components': 'rail.components',
  'panel.properties': 'rail.properties',
  'panel.apps': 'rail.apps',
  'panel.code': 'rail.code',
  'panel.files': 'rail.files',
  'panel.selectors': 'rail.selectors',
  'panel.audits': 'rail.audits',
  'panel.projectSettings': 'rail.settings',
  'panel.ai': 'rail.ai',
  'panel.secrets': SETTINGS_VIEW_TITLE_KEYS.secrets,
  'panel.mcp': SETTINGS_VIEW_TITLE_KEYS.mcp,
  'panel.instructions': SETTINGS_VIEW_TITLE_KEYS.instructions,
  'panel.agents': SETTINGS_VIEW_TITLE_KEYS.agents,
  'panel.robots': SETTINGS_VIEW_TITLE_KEYS.robots,
  'panel.sitemap': SETTINGS_VIEW_TITLE_KEYS.sitemap,
  'panel.fonts': SETTINGS_VIEW_TITLE_KEYS.fonts,
  'panel.redirects': SETTINGS_VIEW_TITLE_KEYS.redirects,
  'panel.packages': SETTINGS_VIEW_TITLE_KEYS.packages,
  'panel.config': SETTINGS_VIEW_TITLE_KEYS.config,
  'edit.undo': 'menu.edit.undo',
  'edit.redo': 'menu.edit.redo',
  'edit.insert': 'menu.edit.insertElement',
  'edit.duplicate': 'structure.menu.duplicate',
  'edit.delete': 'structure.menu.delete',
  'edit.wrapBox': 'settings.shortcuts.name.wrapBox',
  'edit.wrapLink': 'settings.shortcuts.name.wrapLink',
  'edit.createComponent': 'settings.shortcuts.name.createComponent',
  'edit.classField': 'settings.shortcuts.name.classField',
  'edit.openCode': 'settings.shortcuts.name.openCode',
  'edit.copySelection': 'menu.edit.copySelection',
  'code.commentLine': 'settings.shortcuts.name.commentLine',
  'code.commentBlock': 'settings.shortcuts.name.commentBlock',
  'view.preview': 'settings.shortcuts.name.preview',
  'view.styleTab': 'settings.shortcuts.name.styleTab',
  'view.settingsTab': 'settings.shortcuts.name.settingsTab',
  'view.followCanvas': 'styleModel.embed.card.followCanvas',
  'view.columnGuide': 'preview.guide.label',
  'view.terminal': 'settings.shortcuts.name.terminal',
  'view.refresh': 'menu.view.reload',
  'view.hardRefresh': 'menu.view.forceReload',
  'project.settings': 'menu.file.settings',
  'project.open': 'menu.file.openProject',
  'project.close': 'menu.file.closeProject',
  'project.pull': 'git.pull.label',
  'ai.addToChat': 'workspace.code.addToChat',
  'ai.screenshot': 'ai.screenshot.button',
};

// The groups, by the first part of a shortcut's id, in the order they are listed.
const GROUPS = [
  { prefix: 'panel.', title: 'settings.shortcuts.group.panels' },
  { prefix: 'edit.', title: 'menu.edit.title' },
  { prefix: 'code.', title: 'settings.shortcuts.group.code' },
  { prefix: 'view.', title: 'menu.view.title' },
  { prefix: 'project.', title: 'settings.shortcuts.group.project' },
  { prefix: 'ai.', title: 'settings.editor.section.ai' },
] as const satisfies readonly { readonly prefix: string; readonly title: MessageKey }[];

// Keys that cannot move, listed so the table answers "what does this key do" for them too. FIXED_SHORTCUTS says why.
const FIXED_ROWS: readonly { readonly name: MessageKey; readonly keys: readonly string[] }[] = [
  { name: 'menu.edit.copy', keys: ['Mod+C'] },
  { name: 'menu.edit.paste', keys: ['Mod+V'] },
  { name: 'settings.shortcuts.name.saveFile', keys: ['Mod+S'] },
  { name: 'settings.shortcuts.name.screenSize', keys: ['1', '9'] },
  { name: 'settings.shortcuts.name.moveSelection', keys: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] },
  { name: 'settings.shortcuts.name.goBack', keys: ['Escape'] },
];

export function ShortcutsSettings() {
  const translate = useTranslate();
  const custom = useCustomShortcuts();
  const [query, setQuery] = useState('');
  const platform = currentDesktopPlatform();
  const wanted = query.trim().toLowerCase();
  // A search finds a name or a key as it is written: "pages", "ctrl+d".
  const matches = (name: MessageKey, chords: readonly string[]): boolean =>
    [translate(name), ...chords.map((chord) => chordLabel(chord, platform))].some((text) => text.toLowerCase().includes(wanted));
  const groups = GROUPS.map((group) => ({
    title: group.title,
    ids: EDITOR_SHORTCUTS.filter((entry) => entry.id.startsWith(group.prefix) && matches(NAMES[entry.id], [...entry.keys, custom[entry.id] ?? []].flat())).map(
      (entry) => entry.id,
    ),
  })).filter((group) => group.ids.length > 0);
  const fixed = FIXED_ROWS.filter((row) => matches(row.name, row.keys));
  return (
    <section className="shortcuts-settings" aria-label={translate('settings.tab.shortcuts')}>
      <div className="shortcuts-settings-bar">
        <SearchField label={translate('settings.shortcuts.search')} value={query} onChange={setQuery} />
        <button type="button" className="shortcuts-settings-reset" disabled={Object.keys(custom).length === 0} onClick={resetCustomShortcuts}>
          {translate('settings.shortcuts.resetAll')}
        </button>
      </div>
      {groups.length + fixed.length === 0 ? (
        <p className="app-settings-status" role="status">
          {translate('ui.dropdown.noMatch')}
        </p>
      ) : (
        <table className="shortcuts-table">
          <thead>
            <tr>
              <th scope="col">{translate('settings.shortcuts.column.name')}</th>
              <th scope="col">{translate('settings.shortcuts.column.default')}</th>
              <th scope="col">{translate('settings.shortcuts.column.custom')}</th>
            </tr>
          </thead>
          {groups.map((group) => (
            <tbody key={group.title}>
              <GroupRow title={translate(group.title)} />
              {group.ids.map((id) => (
                <ShortcutTableRow key={id} id={id} custom={custom} platform={platform} />
              ))}
            </tbody>
          ))}
          {fixed.length > 0 && (
            <tbody>
              <GroupRow title={translate('settings.shortcuts.group.fixed')} />
              {fixed.map((row) => (
                <tr key={row.name}>
                  <th scope="row">{translate(row.name)}</th>
                  <td>
                    <Keys chords={row.keys} platform={platform} range={row.name === 'settings.shortcuts.name.screenSize' ? 'from-to' : 'each'} />
                  </td>
                  <td className="shortcuts-fixed">{translate('settings.shortcuts.fixed')}</td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
      )}
    </section>
  );
}

function GroupRow({ title }: { readonly title: string }) {
  return (
    <tr className="shortcuts-group">
      <th scope="colgroup" colSpan={3}>
        {title}
      </th>
    </tr>
  );
}

function ShortcutTableRow({ id, custom, platform }: { readonly id: EditorShortcutId; readonly custom: CustomShortcuts; readonly platform: NodeJS.Platform }) {
  const translate = useTranslate();
  const { keys, scope } = editorShortcut(id);
  const name = translate(NAMES[id]);
  const own = custom[id];
  const usedBy = (chord: string): string | undefined => {
    const holder = chordHolder(chord, id, custom);
    switch (holder.kind) {
      case 'free':
        return undefined;
      case 'fixed':
        return translate('settings.shortcuts.fixedKey');
      case 'shortcut':
        return translate('settings.shortcuts.usedBy', { name: translate(NAMES[holder.id]) });
      default: {
        const exhaustive: never = holder;
        return exhaustive;
      }
    }
  };
  // A default another shortcut was given while this one had its own key: it does the other thing now, so say so.
  const lost = own === undefined ? keys.map(usedBy).find((text) => text !== undefined) : undefined;
  return (
    <tr>
      <th scope="row">
        {name}
        {lost !== undefined && <span className="shortcuts-lost">{lost}</span>}
      </th>
      <td>
        <Keys chords={keys} platform={platform} range="each" />
      </td>
      <td>
        <ShortcutRecorder
          ariaLabel={translate('settings.shortcuts.customFor', { name })}
          value={own}
          emptyLabel={translate('settings.shortcuts.set')}
          platform={platform === 'darwin' ? 'mac' : 'other'}
          format={(chord) => chordLabel(chord, platform)}
          nameOf={chordOfPress}
          hint={
            scope === 'anywhere'
              ? translate('settings.shortcuts.hint', { modifier: platform === 'darwin' ? '⌘' : 'Ctrl' })
              : translate('settings.shortcuts.hintOther')
          }
          accepts={(chord) => chordFits(id, chord)}
          conflict={usedBy}
          reset={own === undefined ? undefined : { label: translate('settings.shortcuts.useDefault'), onReset: () => setCustomShortcut(id, undefined) }}
          onClear={() => setCustomShortcut(id, undefined)}
          // The shortcut's own default key is no custom key: the defaults come back, all of them.
          onChange={(chord) => setCustomShortcut(id, keys.includes(chord) ? undefined : chord)}
        />
      </td>
    </tr>
  );
}

/** Keys as caps, each on its own, or the two ends of a range ("1 – 9"). */
function Keys({ chords, platform, range }: { readonly chords: readonly string[]; readonly platform: NodeJS.Platform; readonly range: 'each' | 'from-to' }) {
  return (
    <span className="shortcuts-keys">
      {chords.map((chord, index) => (
        <span key={chord} className="shortcuts-key">
          {range === 'from-to' && index > 0 && <span aria-hidden="true">–</span>}
          <kbd>{chordLabel(chord, platform)}</kbd>
        </span>
      ))}
    </span>
  );
}
