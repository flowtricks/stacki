// Where the person's opt-in to Claude API billing is kept, on this computer only (docs/contracts.md, "Claude billing").
//
// One file in the app's data folder (`claude-billing.json`), never in a project (`.stacki/` is committed to Git),
// never in the app's settings file, and never anywhere else. It holds one value sealed by the operating system's own
// encryption (Electron safeStorage), as CMS keys and deploy links are: the key AND the choice of whether it is in use.
// Sealing the choice with the key is the point: a plain file or a plain setting cannot switch billing on, because
// the only thing that does is a payload this computer's keychain opened and that says `api-key`. The key is not
// readable from the file, nothing here logs it, and without working encryption it is not kept at all.
//
// Nothing else decides: not the environment, not the shell, not a project file. The default is the subscription.
//
// Bounds: one file, `FILE_BYTES_MAX`; one key, `CLAUDE_API_KEY_LIMITS.charsMax`. A missing, oversized, damaged or
// unopenable file reads as "no key", which is the subscription.
import fs from 'node:fs';
import path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { record, text } from '../../../shared/core/boundary';
import { err, ok } from '../../../shared/core/result';
import type { ClaudeBillingReply, ClaudeBillingRequest, ClaudeBillingState } from '../../../shared/ipc/claudeBillingChannel';
import { SUBSCRIPTION_BILLING, type ClaudeBilling } from '../../lib/claudeSubscriptionOnly';
import { parseClaudeApiKey, type ClaudeApiKey } from '../../../shared/properties/ai/claudeApiKey';

/** The operating system's encryption, as Electron's safeStorage offers it. */
export interface ClaudeBillingCrypt {
  readonly available: () => boolean;
  readonly encrypt: (text: string) => Buffer;
  readonly decrypt: (data: Buffer) => string;
}

const FILE_BYTES_MAX = 16 * 1024;
const SEALED_CHARS_MAX = 8 * 1024;
const STORE_FILE = 'claude-billing.json';

/** What the sealed value says: a key, and whether the person turned billing on for it. */
interface Saved {
  readonly key: ClaudeApiKey;
  readonly choice: 'subscription' | 'api-key';
}

export class ClaudeBillingStore {
  /** The opened file, read once: opening asks the system keychain, which should not happen at every message. `undefined`: not read yet. */
  private opened: { readonly saved: Saved | undefined } | undefined;

  constructor(
    private readonly crypt: ClaudeBillingCrypt,
    /** The app's data folder, read when first needed (it is set once the app is ready). */
    private readonly folder: () => string,
  ) {}

  /** What the renderer is told: never the key. */
  state(): ClaudeBillingState {
    if (!this.crypt.available()) {
      return { kind: 'unavailable' };
    }
    const saved = this.saved();
    if (saved === undefined) {
      return { kind: 'subscription', key: 'none' };
    }
    return saved.choice === 'api-key' ? { kind: 'api-key' } : { kind: 'subscription', key: 'saved' };
  }

  /** What a Claude process is started with. Main process only: the key never crosses IPC. */
  current(): ClaudeBilling {
    const saved = this.crypt.available() ? this.saved() : undefined;
    return saved?.choice === 'api-key' ? { kind: 'api-key', key: saved.key } : SUBSCRIPTION_BILLING;
  }

  apply(request: ClaudeBillingRequest): ClaudeBillingReply {
    switch (request.kind) {
      case 'read':
        return ok(this.state());
      case 'enable':
        return this.enable(request);
      case 'disable':
        return this.disable();
      case 'remove':
        return this.remove();
      default: {
        const exhaustive: never = request;
        return exhaustive;
      }
    }
  }

  private enable(request: Extract<ClaudeBillingRequest, { readonly kind: 'enable' }>): ClaudeBillingReply {
    // Fail closed: without the system's encryption no key is kept, and nothing is turned on.
    if (!this.crypt.available()) {
      return err('unavailable');
    }
    let key: ClaudeApiKey;
    if (request.key === undefined) {
      const saved = this.saved();
      if (saved === undefined) {
        return err('no-key');
      }
      key = saved.key;
    } else {
      const parsed = parseClaudeApiKey(request.key);
      if (!parsed.ok) {
        return err('bad-key');
      }
      key = parsed.value;
    }
    if (!this.save({ key, choice: 'api-key' })) {
      return err('save-failed');
    }
    assert(this.current().kind === 'api-key', 'ClaudeBillingStore.enable: a saved choice reads back as pay-per-use');
    return ok(this.state());
  }

  private disable(): ClaudeBillingReply {
    const saved = this.saved();
    if (saved === undefined || saved.choice === 'subscription') {
      return ok(this.state());
    }
    if (!this.save({ key: saved.key, choice: 'subscription' })) {
      return err('save-failed');
    }
    assert(this.current().kind === 'subscription', 'ClaudeBillingStore.disable: the subscription is in use again');
    return ok(this.state());
  }

  private remove(): ClaudeBillingReply {
    try {
      fs.rmSync(this.file(), { force: true });
    } catch {
      // The failure's own words are dropped: a disk error must never quote what it was handling.
      return err('save-failed');
    }
    this.opened = { saved: undefined };
    assert(this.current().kind === 'subscription', 'ClaudeBillingStore.remove: with no key the subscription is in use');
    assert(!fs.existsSync(this.file()), 'ClaudeBillingStore.remove: the file is gone');
    return ok(this.state());
  }

  private saved(): Saved | undefined {
    this.opened ??= { saved: this.read() };
    return this.opened.saved;
  }

  private file(): string {
    return path.join(this.folder(), STORE_FILE);
  }

  // A missing, oversized, foreign or damaged file reads as "no key": whatever it held can no longer be used.
  private read(): Saved | undefined {
    try {
      const file = this.file();
      if (fs.statSync(file).size > FILE_BYTES_MAX) {
        return undefined;
      }
      const outer: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
      const wrapper = record(outer);
      const sealed = text(wrapper['sealed']);
      if (wrapper['version'] !== 1 || sealed.length > SEALED_CHARS_MAX) {
        return undefined;
      }
      const inner: unknown = JSON.parse(this.crypt.decrypt(Buffer.from(sealed, 'base64')));
      const value = record(inner);
      const key = parseClaudeApiKey(value['key']);
      const choice = value['choice'] === 'api-key' ? 'api-key' : value['choice'] === 'subscription' ? 'subscription' : undefined;
      return value['version'] === 1 && key.ok && choice !== undefined ? { key: key.value, choice } : undefined;
    } catch {
      // A locked keychain, or a value sealed on another computer, reads as no key so the person enters it again.
      return undefined;
    }
  }

  /** Seals and writes atomically, owner-only; true when the value reads back unchanged. */
  private save(value: Saved): boolean {
    try {
      const sealed = this.crypt.encrypt(JSON.stringify({ version: 1, key: value.key, choice: value.choice })).toString('base64');
      assert(sealed.length <= SEALED_CHARS_MAX, 'ClaudeBillingStore.save: a sealed key stays within its size');
      const body = JSON.stringify({ version: 1, sealed });
      assert(body.length <= FILE_BYTES_MAX, 'ClaudeBillingStore.save: the file stays within its size');
      const file = this.file();
      const temporary = `${file}.${process.pid}.tmp`;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(temporary, body, { mode: 0o600 });
      fs.renameSync(temporary, file);
    } catch {
      return false;
    }
    this.opened = undefined;
    const back = this.saved();
    return back?.key === value.key && back.choice === value.choice;
  }
}
