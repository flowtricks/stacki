// English `deepLink` strings: the source of truth for every key beginning `deepLink.` (docs/i18n.md). Alphabetical.
// Each key is a stable dotted name; the other locales hold exactly these keys, checked by the compiler and the parity test.
// The words a `stacki://` link puts on screen: its confirmation dialog, its toasts and "Copy open link" (docs/deep-links.md).
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'deepLink.copy.done': 'Open link copied',
  'deepLink.copy.failed': 'Stacki couldn’t copy the open link.',
  'deepLink.copy.menu': 'Copy open link',
  'deepLink.copy.none': 'This project isn’t connected to GitHub or another host, so it has no open link yet.',
  'deepLink.dialog.branch': 'Branch',
  'deepLink.dialog.destination': 'Saved to',
  'deepLink.dialog.download.body': 'Stacki will download this project to {destination} and open it.',
  'deepLink.dialog.download.title': 'Open {project} from {source}?',
  'deepLink.dialog.downloading': 'Downloading…',
  'deepLink.dialog.existing.body': 'You already have this project in {path}. Nothing will be downloaded.',
  'deepLink.dialog.existing.confirm': 'Open the project you already have',
  'deepLink.dialog.existing.title': 'Open {project} from {source}?',
  'deepLink.dialog.folder.body': 'Stacki will open the project in {path}.',
  'deepLink.dialog.folder.title': 'Open {project}?',
  'deepLink.dialog.open': 'Open',
  'deepLink.dialog.subfolder': 'Site folder',
  'deepLink.dialog.trust':
    'A link asked Stacki to open this project. Opening a project starts its site on this computer, which runs the project’s own code, so only open projects you trust.',
  'deepLink.failure.accessDenied': 'Stacki couldn’t download this project. Check that you have access to it, then open the link again.',
  'deepLink.failure.branchMissing': 'This project has no branch with the name in the link.',
  'deepLink.failure.destinationTaken': 'A folder with this project’s name appeared while Stacki was getting ready. Open the link again.',
  'deepLink.failure.downloadFailed': 'Stacki couldn’t download this project.',
  'deepLink.failure.gitMissing': 'Stacki needs Git to download projects. Install Git, then open the link again.',
  'deepLink.failure.notProject': 'The folder in this link isn’t a project Stacki can open.',
  'deepLink.failure.offline': 'Stacki couldn’t reach where this project is kept. Check your connection, then open the link again.',
  'deepLink.failure.signIn': 'Sign in to GitHub',
  'deepLink.failure.signInNeeded': 'Stacki couldn’t download this project. If it’s private, sign in to GitHub, then open the link again.',
  'deepLink.failure.signedIn': 'Signed in to GitHub. Open the link again to download the project.',
  'deepLink.failure.subfolderMissing': 'The project downloaded, but the folder named in the link isn’t in it.',
  'deepLink.failure.timedOut': 'The download took too long and was stopped. Open the link again to try once more.',
  'deepLink.menu.title': 'Project options',
  'deepLink.notice.cooldown': 'You just canceled this link. Try again in a moment.',
  'deepLink.notice.credentials': 'This link has a password or token in it, so Stacki won’t use it.',
  'deepLink.notice.invalid': 'Stacki can’t open this link. It isn’t a Stacki open link.',
  'deepLink.notice.newerVersion': 'This link was made for a newer Stacki. Update Stacki, then open it again.',
  'deepLink.notice.noRoom': 'Stacki couldn’t find a free folder name to download this project into.',
  'deepLink.notice.notProject': 'There’s no Astro project at the folder in this link.',
  'deepLink.notice.queued': 'Another link is waiting. Stacki will ask about it next.',
  'deepLink.notice.remote': 'Stacki can’t download from the address in this link. Links can use https or ssh addresses only.',
  'deepLink.notice.replaced': 'A newer link replaced the one that was waiting.',
  'deepLink.notice.tooLong': 'This link is too long for Stacki to open.',
  'deepLink.notice.unknownHost':
    'Stacki doesn’t open projects from {host}. Links can open projects from GitHub, GitLab, Bitbucket and places your projects already come from.',
  'deepLink.notice.unknownPart': 'This link asks for something this version of Stacki doesn’t know, so it wasn’t opened.',
  'deepLink.page.missing': 'The page in the link isn’t in this project, so Stacki opened the home page.',
} as const satisfies CatalogOf<`deepLink.${string}`>;

export type MessageKey = keyof typeof messages;
