// Which of a project's files hold secrets, by name.

/** Whether a file's content is a secret: never kept or copied without need, and the first to go from a copy that is removed. */
export function isSecretFile(rel: string): boolean {
  const name = rel.split('/').at(-1) ?? rel;
  if (name.startsWith('.env') || name === '.dev.vars') {
    return true;
  }
  return /\.(pem|key|p12|pfx)$/i.test(name);
}
