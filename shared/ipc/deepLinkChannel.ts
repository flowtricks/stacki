// What main and the renderer say to each other about a `stacki://` link (shared/ipc/deepLink.ts has the link itself).
// Main reads the link, decides what opening it would mean and hands the renderer an offer: the facts the confirmation
// dialog names, under an id main made. The renderer can only answer that id with Open or Cancel; it never names a
// remote, a folder or a command, so a page in the window cannot use these channels to clone or open anything else.
//
//   deepLink:message  (push)    an offer to ask about, or a notice to show as a toast
//   deepLink:take     (invoke)  the messages that waited while no page listened (a cold start, a reload)
//   deepLink:answer   (invoke)  Open or Cancel for an offer; what happened
//   deepLink:projectLink        the open project's own link, for "Copy open link"
import { list, object, pathText, record, text } from '../core/boundary';
import { DEEP_LINK_REJECTIONS, parsePage, type DeepLinkPage, type DeepLinkRejection } from './deepLink';
import { parseFolderOpenChoice, type FolderOpenChoice } from './folderOpen';

export const DEEP_LINK_CHANNEL_LIMITS = {
  /** Messages `deepLink:take` hands over: the one offer and the newest notice. */
  messagesMax: 2,
  /** A name, a host or a repository path as the dialog shows it. */
  labelCharsMax: 512,
} as const satisfies Record<string, number>;

/** Why an offer could not be made for a link that parsed. */
export const DEEP_LINK_NOTICE_KINDS = ['rejected', 'unknownHost', 'queued', 'replaced', 'cooldown', 'notProject', 'noRoom'] as const;

export type DeepLinkNotice =
  | { readonly kind: 'rejected'; readonly reason: DeepLinkRejection }
  /** A host that is neither GitHub, GitLab nor Bitbucket, nor one the person's own projects come from. */
  | { readonly kind: 'unknownHost'; readonly host: string }
  /** Another link is being asked about; this one waits. */
  | { readonly kind: 'queued' }
  /** A link was waiting and a newer one took its place. */
  | { readonly kind: 'replaced' }
  /** The person just canceled this same link. */
  | { readonly kind: 'cooldown' }
  /** A folder link to a folder that is missing or is not an Astro project. */
  | { readonly kind: 'notProject' }
  /** Every free name for the download folder is taken. */
  | { readonly kind: 'noRoom' };

/** What the dialog asks about. Every field is what main found, never the link's own words. */
export type DeepLinkOffer =
  | {
      readonly kind: 'download';
      readonly id: string;
      readonly projectName: string;
      /** ASCII, as parsed: the real host, so a lookalike name cannot hide. */
      readonly host: string;
      readonly repositoryPath: string;
      readonly branch?: string;
      readonly subfolder?: string;
      /** The new folder the project will be downloaded into. */
      readonly destination: string;
    }
  | {
      readonly kind: 'existing';
      readonly id: string;
      readonly projectName: string;
      readonly host: string;
      readonly repositoryPath: string;
      readonly projectPath: string;
    }
  | { readonly kind: 'folder'; readonly id: string; readonly projectName: string; readonly projectPath: string };

export type DeepLinkMessage = { readonly kind: 'offer'; readonly offer: DeepLinkOffer } | { readonly kind: 'notice'; readonly notice: DeepLinkNotice };

export const DEEP_LINK_ANSWERS = ['open', 'cancel'] as const;
export type DeepLinkAnswer = (typeof DEEP_LINK_ANSWERS)[number];

/** Why Open did not open: each is a toast. */
export const DEEP_LINK_FAILURES = [
  'signInNeeded',
  'accessDenied',
  'offline',
  'branchMissing',
  'subfolderMissing',
  'destinationTaken',
  'timedOut',
  'gitMissing',
  'notProject',
  'downloadFailed',
] as const;
export type DeepLinkFailure = (typeof DEEP_LINK_FAILURES)[number];

export type DeepLinkOutcome =
  | { readonly kind: 'canceled' }
  /** Opened: the answer "Open from folder" gives for the folder, routed by the screen as any folder is, and the page to land on. */
  | { readonly kind: 'opened'; readonly choice: FolderOpenChoice; readonly page?: DeepLinkPage }
  | { readonly kind: 'failed'; readonly reason: DeepLinkFailure }
  /** The offer is no longer the one main holds (answered already, or replaced after a reload). */
  | { readonly kind: 'stale' };

/** "Copy open link": the link, or none when the project has no remote a link can carry. */
export type ProjectOpenLink = { readonly kind: 'link'; readonly link: string } | { readonly kind: 'none' };

export function parseDeepLinkOfferId(input: unknown): string {
  const value = text(input);
  if (!/^[0-9a-f]{32}$/.test(value)) {
    throw new Error('DeepLinkOffer.id: expected 32 hex characters');
  }
  return value;
}

export function parseDeepLinkAnswerRequest(input: unknown): { readonly id: string; readonly answer: DeepLinkAnswer } {
  const fields = record(input);
  const answer = DEEP_LINK_ANSWERS.find((known) => known === fields['answer']);
  if (answer === undefined) {
    throw new Error('DeepLinkAnswer: unknown value');
  }
  return { id: parseDeepLinkOfferId(fields['id']), answer };
}

export function parseProjectOpenLinkRequest(input: unknown): { readonly page?: string } {
  return object({ page: (value: unknown) => (value === undefined ? undefined : label(value)) })(input);
}

export function parseDeepLinkMessage(input: unknown): DeepLinkMessage {
  const fields = record(input);
  if (fields['kind'] === 'offer') {
    return { kind: 'offer', offer: parseDeepLinkOffer(fields['offer']) };
  }
  if (fields['kind'] === 'notice') {
    return { kind: 'notice', notice: parseDeepLinkNotice(fields['notice']) };
  }
  throw new Error('DeepLinkMessage.kind: unknown value');
}

export function parseDeepLinkMessages(input: unknown): readonly DeepLinkMessage[] {
  const messages = list(parseDeepLinkMessage)(input);
  if (messages.length > DEEP_LINK_CHANNEL_LIMITS.messagesMax) {
    throw new Error('DeepLinkMessages: exceeds limit');
  }
  return messages;
}

export function parseDeepLinkNotice(input: unknown): DeepLinkNotice {
  const fields = record(input);
  switch (fields['kind']) {
    case 'rejected': {
      const reason = DEEP_LINK_REJECTIONS.find((known) => known === fields['reason']);
      if (reason === undefined) {
        throw new Error('DeepLinkNotice.reason: unknown value');
      }
      return { kind: 'rejected', reason };
    }
    case 'unknownHost':
      return { kind: 'unknownHost', host: label(fields['host']) };
    case 'queued':
    case 'replaced':
    case 'cooldown':
    case 'notProject':
    case 'noRoom':
      return { kind: fields['kind'] };
    default:
      throw new Error('DeepLinkNotice.kind: unknown value');
  }
}

export function parseDeepLinkOffer(input: unknown): DeepLinkOffer {
  const fields = record(input);
  const id = parseDeepLinkOfferId(fields['id']);
  const projectName = label(fields['projectName']);
  switch (fields['kind']) {
    case 'download':
      return {
        kind: 'download',
        id,
        projectName,
        host: label(fields['host']),
        repositoryPath: label(fields['repositoryPath']),
        ...(fields['branch'] === undefined ? {} : { branch: label(fields['branch']) }),
        ...(fields['subfolder'] === undefined ? {} : { subfolder: label(fields['subfolder']) }),
        destination: absolutePath(fields['destination']),
      };
    case 'existing':
      return {
        kind: 'existing',
        id,
        projectName,
        host: label(fields['host']),
        repositoryPath: label(fields['repositoryPath']),
        projectPath: absolutePath(fields['projectPath']),
      };
    case 'folder':
      return { kind: 'folder', id, projectName, projectPath: absolutePath(fields['projectPath']) };
    default:
      throw new Error('DeepLinkOffer.kind: unknown value');
  }
}

export function parseDeepLinkOutcome(input: unknown): DeepLinkOutcome {
  const fields = record(input);
  switch (fields['kind']) {
    case 'canceled':
    case 'stale':
      return { kind: fields['kind'] };
    case 'failed': {
      const reason = DEEP_LINK_FAILURES.find((known) => known === fields['reason']);
      if (reason === undefined) {
        throw new Error('DeepLinkOutcome.reason: unknown value');
      }
      return { kind: 'failed', reason };
    }
    case 'opened': {
      const choice = parseFolderOpenChoice(fields['choice']);
      const page = fields['page'] === undefined ? undefined : parseWirePage(fields['page']);
      return page === undefined ? { kind: 'opened', choice } : { kind: 'opened', choice, page };
    }
    default:
      throw new Error('DeepLinkOutcome.kind: unknown value');
  }
}

export function parseProjectOpenLink(input: unknown): ProjectOpenLink {
  const fields = record(input);
  if (fields['kind'] === 'none') {
    return { kind: 'none' };
  }
  if (fields['kind'] === 'link') {
    const link = text(fields['link']);
    if (!link.startsWith('stacki://open?')) {
      throw new Error('ProjectOpenLink.link: expected a stacki://open link');
    }
    return { kind: 'link', link };
  }
  throw new Error('ProjectOpenLink.kind: unknown value');
}

function parseWirePage(input: unknown): DeepLinkPage {
  const fields = record(input);
  const value = fields['kind'] === 'route' ? fields['route'] : fields['name'];
  const page = parsePage(label(value));
  if (!page.ok) {
    throw new Error('DeepLinkPage: not a page a link may name');
  }
  if (page.value.kind !== fields['kind']) {
    throw new Error('DeepLinkPage.kind: does not match its value');
  }
  return page.value;
}

function label(input: unknown): string {
  const value = text(input);
  if (value.length === 0) {
    throw new Error('DeepLink label: expected non-empty string');
  }
  if (value.length > DEEP_LINK_CHANNEL_LIMITS.labelCharsMax) {
    throw new Error('DeepLink label: exceeds limit');
  }
  return value;
}

function absolutePath(input: unknown): string {
  const value = pathText(input);
  if (value.startsWith('/')) {
    return value;
  }
  if (/^[A-Za-z]:[\\/]/.test(value)) {
    return value;
  }
  throw new Error('DeepLink path: expected an absolute path');
}
