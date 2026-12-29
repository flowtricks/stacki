// What making a new settings file from an old one leaves out. Its own file because Studio makes that file too, for a
// publish, and has no Packages screen, so the rest of the packages contract is not in its copy of the source.
/** A setting that was not carried over: `secret`, a password or key left out by Stacki; `tool`, with Cloudflare's own words. */
export interface LeftSetting {
  readonly path: string;
  readonly reason: { readonly kind: 'secret' } | { readonly kind: 'tool'; readonly text: string };
}
