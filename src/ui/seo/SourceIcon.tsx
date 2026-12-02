// The small mark before an editor's status line for what makes the file: a package for an integration, code for
// an endpoint or EmDash's route, a file for one kept in public/, a terminal for a build script, a link for a host
// redirect. Central icons only; a record over every kind, so a new kind is a compile error here until it has one.
import type { ComponentType } from 'react';
import type { SeoSource, SeoSourceKind } from '../../../shared/properties/seo/seoContract';
import { CodeIcon, FileIcon, LinkIcon, PlugIcon, TerminalIcon } from '../Icons';

const ICONS: Readonly<Record<SeoSourceKind, ComponentType<{ readonly size?: number }>>> = {
  'public-file': FileIcon,
  endpoint: CodeIcon,
  integration: PlugIcon,
  emdash: CodeIcon,
  'build-script': TerminalIcon,
  redirect: LinkIcon,
};

export function SourceIcon({ source }: { readonly source: SeoSource }) {
  const Icon = ICONS[source.kind];
  return <Icon size={14} />;
}
