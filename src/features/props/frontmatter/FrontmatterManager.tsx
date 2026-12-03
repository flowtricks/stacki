// The Frontmatter manager: what the page's frontmatter imports and declares, managed under the Edit code button
// in four sections, Assets, Components, Other files and Variables. It reads the page once per version
// (readInventory.ts) and writes every edit through the host's one page writer, one undo step each. A page without
// frontmatter, or whose frontmatter is not code (Markdown's YAML), shows nothing here.
import { useMemo } from 'react';
import { readInventory } from '../../../../shared/engine/frontmatterManager/readInventory';
import { sectionOf } from '../../../../shared/engine/frontmatterManager/importGroup';
import AssetsSection from './AssetsSection';
import ComponentsSection from './ComponentsSection';
import OtherFilesSection from './OtherFilesSection';
import VariablesSection from './VariablesSection';
import { foldedImports, isFolded } from './importFold';
import type { FrontmatterManagerHost } from './managerHost';
import './frontmatterManager.css';

export default function FrontmatterManager({ host, projectPath }: { readonly host: FrontmatterManagerHost; readonly projectPath: string | undefined }) {
  const file = host.file;
  const inventory = useMemo(() => (file === undefined ? undefined : readInventory(file)), [file]);
  if (inventory?.frontmatter === undefined) {
    return undefined;
  }
  const assets = inventory.imports.filter((entry) => sectionOf(entry.group) === 'assets');
  const components = inventory.imports.filter((entry) => sectionOf(entry.group) === 'components');
  // A file import only one variable reads is shown with that variable, not as a row of its own (importFold.ts).
  const folded = foldedImports(inventory);
  const files = inventory.imports.filter((entry) => sectionOf(entry.group) === 'files' && !isFolded(folded, entry));
  return (
    <div className="fm-manager">
      <AssetsSection host={host} inventory={inventory} rows={assets} />
      <ComponentsSection host={host} inventory={inventory} rows={components} />
      <OtherFilesSection host={host} inventory={inventory} rows={files} />
      <VariablesSection host={host} inventory={inventory} folded={folded} projectPath={projectPath} filePath={host.pagePath} />
    </div>
  );
}
