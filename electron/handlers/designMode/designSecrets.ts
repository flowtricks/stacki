// Design mode (experimental, removable: docs/design-mode/REMOVE.md): which files hold secrets.

/** A file whose content is a secret: never kept in a draft, and deleted on its own from a copy that cannot go yet. */
export function isSecretFile(rel: string): boolean {
  const name = rel.split('/').at(-1) ?? rel;
  if (name.startsWith('.env') || name === '.dev.vars') {
    return true;
  }
  return /\.(pem|key|p12|pfx)$/i.test(name);
}
