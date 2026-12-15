import { gitWorkspaceBusy } from '../history/gitWorkspaceLease';
import { managedHostingFromEnvironment, managedPublishConfig } from './managedHosting';
import { deploysFromStacki, parsePublishSource, type PublishConfig, type PublishTarget } from '../../../vendor/stacki/shared/properties/publishConfig';
import { deployHosting, runPublishScripts } from '../../../vendor/stacki/electron/project/publishCommands';
import { readMetadataSource } from '../settings/projectMetadata';
import { deploymentFromEnvironment } from './deployment';
import { readFile, writeFile, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { GitHubRepository, type RepositoryAccess } from '../github/github';
import { RemoteRepository } from '../github/remoteRepository';
import { ok } from '../../../vendor/stacki/shared/core/result';
import type { PublishReceipt } from '../github/nativePublish';
import { NativeRepository } from '../github/nativeRepository';
import { capturePublishSource, type PublishedFile } from './publishSource';
import { createHostingSnapshot } from './publishHostingSnapshot';
import { published, publishFailure, PublishFailure } from './publishFailure';
import { record, string } from '../../shared/validation';
import { SerialQueue } from '../../shared/serialQueue';
import type { ReviewReceipt } from '../../../vendor/stacki/shared/properties/publishReview';
import type { MessageRef } from '../../../vendor/stacki/shared/core/i18n/messageReference';
import { described, type Described } from '../../../vendor/stacki/shared/properties/i18n/messageRef';
import type { GitHubFollow } from '../history/gitWorkspaceActions';
import type { PublishAction } from '../../../vendor/stacki/shared/properties/projectRoles';

export type PublishStage = 'preparing' | 'building' | 'committing' | 'cleanup' | 'deploying';
export type PublishState =
  | ({ readonly kind: 'review-open'; readonly id: string } & ReviewReceipt)
  | { readonly kind: 'idle' }
  | {
      readonly kind: 'building';
      readonly id: string;
      readonly stage?: PublishStage;
      readonly deployment?: 'pending';
    }
  | {
      readonly kind: 'committed';
      readonly id: string;
      readonly sha: string;
      readonly url: string;
      readonly cleanupWarning?: string;
      readonly cleanupWarningRef?: MessageRef | undefined;
      readonly github?: 'skipped';
      readonly deployment?: 'live' | 'pending';
      readonly custom?: 'github' | 'script';
    }
  | { readonly kind: 'failed'; readonly id: string; readonly message: string; readonly messageRef?: MessageRef | undefined };
export class Publisher {
  private current: PublishState = { kind: 'idle' };
  private readonly listeners = new Set<(state: PublishState) => void>();
  get state() {
    return this.current;
  }
  set state(state: PublishState) {
    this.current = state;
    for (const listener of this.listeners) {
      listener(state);
    }
  }
  subscribe(listener: (state: PublishState) => void) {
    this.listeners.add(listener);
    listener(this.current);
    return () => this.listeners.delete(listener);
  }
  private running = false;
  constructor(
    readonly root: string,
    readonly github: RepositoryAccess | undefined,
    readonly coordinator = new SerialQueue(),
    readonly build: (root: string) => Promise<void> = runBuild,
    readonly cleanup?: (files: readonly PublishedFile[], sha: string) => Promise<{ readonly warning?: string }>,
    readonly deploy: ((sha: string) => Promise<'live' | 'pending'>) | undefined = deploymentFromEnvironment(),
    readonly refresh?: () => Promise<unknown>,
    readonly persistDraft?: () => Promise<void>,
    readonly managedHosting = managedHostingFromEnvironment(),
    /** Take GitHub's new commits into the draft first, when they leave its changes alone (gitWorkspaceFollow.ts). */
    readonly follow?: () => Promise<GitHubFollow>,
  ) {}
  /** Who asked for the running publish, when they are not a GitHub person: named in its commit message (publishAttribution.ts). */
  private editor: string | undefined;
  /** `review` when the running publish was asked for by a role that may only send for review (projectRoles.ts publishAction). */
  private action: PublishAction = 'publish';
  start(target: PublishTarget = 'all', editor?: string, action: PublishAction = 'publish'): PublishState {
    if (!this.github && target !== 'hosting') {
      throw new Error('Configure the GitHub App and repository before publishing.');
    }
    if (!this.running) {
      // Respond before building. The browser polls this job instead of holding
      // one request open through a build, GitHub commit, and storage cleanup.
      this.editor = editor;
      this.action = action;
      void this.publish(target).catch((error: unknown) => {
        queueMicrotask(() => {
          throw error;
        });
      });
    }
    return this.state;
  }
  async publish(target: PublishTarget = 'all') {
    if (!this.github && target !== 'hosting') {
      throw new Error('Configure the GitHub App and repository before publishing.');
    }
    if (gitWorkspaceBusy(this.root)) {
      throw new PublishFailure(described('publish.studio.error.gitBusy'));
    }
    if (this.running) {
      throw new Error('A publish is already running');
    }
    this.running = true;
    const id = randomUUID();
    const progress = {
      kind: 'building' as const,
      id,
      ...(this.deploy ? { deployment: 'pending' as const } : {}),
    };
    this.state = { ...progress, stage: 'preparing' };
    const temporary = path.join(tmpdir(), 'astro-studio-publish-' + id);
    const snapshot = path.join(temporary, 'site');
    let savedToGitHub = false;
    try {
      const storedConfig = published(
        await readMetadataSource(this.root, 'publish')
          .then((stored) => parsePublishSource(stored.source))
          .then(ok, publishFailure),
      );
      const config = managedPublishConfig(storedConfig, target, this.deploy ? this.managedHosting : undefined);
      if (target !== 'github' && config.customHosting?.deploy === 'link' && config.githubWorkflow?.kind !== 'pull-request') {
        // Refused before anything is built or committed: Studio keeps no deploy links.
        throw new PublishFailure(described('publish.custom.link.studio'));
      }
      if (config.githubWorkflow?.kind === 'pull-request' || this.action === 'review') {
        // A review always goes to GitHub; only a publisher who asked for a deploy alone is told it cannot happen here.
        if (target === 'hosting' && this.action === 'publish') {
          throw new PublishFailure(described('error.publish.reviewHint'));
        }
        return await this.submitReview(temporary, progress);
      }
      if (target !== 'hosting' && (await this.followBeforePublish()) === 'review') {
        // Someone changed the same content on GitHub meanwhile. Publishing over it would lose one side, so the change
        // goes to review instead: nothing is discarded, and the repository's maintainers are told by GitHub itself.
        return await this.submitReview(temporary, progress);
      }
      if (target === 'hosting') {
        return await this.publishHosting(snapshot, progress, config);
      }
      const { files, result } = await this.buildAndCommit(snapshot, progress, config, target);
      savedToGitHub = true;
      return await this.completePublish(snapshot, progress, config, target, files, result);
    } catch (error) {
      if (!(error instanceof PublishFailure)) {
        throw error;
      }
      // After a GitHub save, the earlier failure's English text travels as a parameter: a composite cannot reuse its reference.
      const problem = savedToGitHub ? described('publish.studio.error.savedThenFailed', { message: error.message }) : error.problem;
      this.state = { kind: 'failed', id, message: problem.message, ...(problem.messageRef === undefined ? {} : { messageRef: problem.messageRef }) };
      return this.state;
    } finally {
      this.running = false;
      const cleanup = await rm(temporary, { recursive: true, force: true }).then(ok, publishFailure);
      if (!cleanup.ok) {
        console.error('Publish temporary directory cleanup failed.');
      }
    }
  }
  private async completePublish(
    snapshot: string,
    progress: Extract<PublishState, { kind: 'building' }>,
    config: PublishConfig,
    target: PublishTarget,
    files: readonly PublishedFile[],
    result: PublishReceipt,
  ): Promise<PublishState> {
    this.state = { ...progress, stage: 'cleanup' };
    if (this.github) {
      published(await this.github.acceptBase(result.sha).then(ok, publishFailure));
    }
    published(await writeFile(path.join(this.root, '.stacki/studio/state/github-base.json'), JSON.stringify({ sha: result.sha })).then(ok, publishFailure));
    const cleanupWarning = await this.cleanPublishedAssets(files, result.sha);
    const deployment =
      target === 'github'
        ? undefined
        : deploysFromStacki(config)
          ? await this.deployConfigured(snapshot, progress, config, target)
          : this.deploy
            ? await this.confirmDeployment(result.sha, progress)
            : undefined;
    if (target !== 'github' && deploysFromStacki(config)) {
      await afterPublish(snapshot, config, target, { hostingComplete: deployment === 'live' });
    }
    this.state = {
      kind: 'committed',
      id: progress.id,
      ...result,
      ...(cleanupWarning
        ? { cleanupWarning: cleanupWarning.message, ...(cleanupWarning.messageRef === undefined ? {} : { cleanupWarningRef: cleanupWarning.messageRef }) }
        : {}),
      ...(deployment ? { deployment } : {}),
      ...customHandoff(config, target),
    };
    return this.state;
  }
  private async submitReview(temporary: string, progress: Extract<PublishState, { kind: 'building' }>): Promise<PublishState> {
    if (!this.github?.review) {
      throw new PublishFailure(described('publish.studio.error.noReview'));
    }
    if (this.refresh) {
      published(await this.refresh().then(ok, publishFailure));
    }
    // A review never waits for anyone to pull: when GitHub changed the same files, the request is opened on the draft's
    // own base and GitHub shows the reviewer what to reconcile. Nothing the person wrote is held back or discarded.
    const followed = this.follow ? published(await this.follow().then(ok, publishFailure)) : undefined;
    const behind = followed?.kind === 'overlap' || followed?.kind === 'refused' ? 'allowed' : 'refused';
    const captured = await this.coordinator.run(async () => {
      await this.persistDraft?.();
      const expectedHead = published(
        await readFile(path.join(this.root, '.stacki/studio/state/github-base.json'), 'utf8')
          .then((body) => {
            const baseline: unknown = JSON.parse(body);
            const sha = string(record(baseline)['sha'], 40);
            if (!/^[a-f0-9]{40}$/.test(sha)) {
              throw new Error('Invalid review baseline.');
            }
            return sha;
          })
          .then(ok, publishFailure),
      );
      return { expectedHead, source: published(await capturePublishSource(this.root, temporary)) };
    });
    this.state = { ...progress, stage: 'committing' };
    const receipt = published(await this.github.review(captured.source, captured.expectedHead, { behind }));
    this.state = { kind: 'review-open', id: progress.id, ...receipt };
    return this.state;
  }
  private async buildAndCommit(snapshot: string, progress: Extract<PublishState, { kind: 'building' }>, config: PublishConfig, target: PublishTarget) {
    const github = this.github;
    if (!github) {
      throw new Error('GitHub is not configured');
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      this.state = { ...progress, stage: 'preparing' };
      if (this.refresh) {
        published(await this.refresh().then(ok, publishFailure));
      }
      if (attempt > 0 && (await this.followBeforePublish()) === 'review') {
        // GitHub moved again between following it and committing, this time onto the same content.
        throw new PublishFailure(described('publish.studio.error.githubOverlap'));
      }
      const { source, expectedHead } = await this.coordinator.run(async () => {
        await this.persistDraft?.();
        const expectedHead = published(
          await readFile(path.join(this.root, '.stacki/studio/state/github-base.json'), 'utf8')
            .then((body) => {
              const baseline: unknown = JSON.parse(body);
              const sha = string(record(baseline)['sha'], 40);
              if (!/^[a-f0-9]{40}$/.test(sha)) {
                throw new Error('Invalid publish baseline.');
              }
              return sha;
            })
            .then(ok, publishFailure),
        );
        if (target !== 'github' && deploysFromStacki(config)) {
          published(await createHostingSnapshot(this.root, snapshot));
        }
        const sourceRoot = target !== 'github' && deploysFromStacki(config) ? snapshot : this.root;
        const captured = published(await capturePublishSource(sourceRoot, path.dirname(snapshot), { assetRoot: this.root }));
        const source = { ...captured, editor: this.editor };
        return { source, expectedHead };
      });
      if (target !== 'github' && deploysFromStacki(config)) {
        this.state = { ...progress, stage: 'building' };
        published(await runPublishScripts(snapshot, config.beforePublish, productionEnvironment(target)).then(ok, publishFailure));
        if (config.buildScript === 'build') {
          published(await this.build(snapshot).then(ok, publishFailure));
        } else {
          published(await runPublishScripts(snapshot, [config.buildScript]).then(ok, publishFailure));
        }
      }
      this.state = { ...progress, stage: 'committing' };
      const result = await github.commit(source, expectedHead);
      if (result.ok) {
        return { files: source.files, result: result.value };
      }
      // GitHub moved between following it and committing: follow it again, a bounded number of times.
      const changed = result.error.code === 'github_changed' || result.error.messageRef?.key === 'git.studio.githubChanged';
      if (!changed || (!this.refresh && !this.follow) || attempt === 2) {
        published(result);
      }
      published(await rm(path.dirname(snapshot), { recursive: true, force: true }).then(ok, publishFailure));
    }
    throw new PublishFailure(described('publish.studio.error.tooFast'));
  }
  /** Follow GitHub before a direct publish: `review` when it cannot be taken in without choosing between two changes. */
  private async followBeforePublish(): Promise<'publish' | 'review'> {
    if (!this.follow) {
      return 'publish';
    }
    const followed = published(await this.follow().then(ok, publishFailure));
    switch (followed.kind) {
      case 'current':
      case 'pulled':
        return 'publish';
      case 'overlap':
      case 'refused':
        if (this.github?.review === undefined) {
          throw new PublishFailure(described('publish.studio.error.githubOverlap'));
        }
        return 'review';
      default: {
        const unknown: never = followed;
        return unknown;
      }
    }
  }
  private async deployConfigured(
    snapshot: string,
    progress: Extract<PublishState, { kind: 'building' }>,
    config: PublishConfig,
    target: PublishTarget,
  ): Promise<'live'> {
    this.state = { ...progress, stage: 'deploying', deployment: 'pending' };
    published(await deployHosting(snapshot, config, productionEnvironment(target)).then(ok, publishFailure));
    return 'live';
  }
  private async publishHosting(snapshot: string, progress: Extract<PublishState, { kind: 'building' }>, config: PublishConfig): Promise<PublishState> {
    if (!deploysFromStacki(config)) {
      throw new PublishFailure(described(config.customHosting === undefined ? 'error.publish.chooseHosting' : 'publish.custom.autoDeploy'));
    }
    await this.coordinator.run(async () => {
      await this.persistDraft?.();
      published(await createHostingSnapshot(this.root, snapshot));
    });
    this.state = { ...progress, stage: 'building', deployment: 'pending' };
    published(await runPublishScripts(snapshot, config.beforePublish, productionEnvironment('hosting')).then(ok, publishFailure));
    if (config.buildScript === 'build') {
      published(await this.build(snapshot).then(ok, publishFailure));
    } else {
      published(await runPublishScripts(snapshot, [config.buildScript]).then(ok, publishFailure));
    }
    await this.deployConfigured(snapshot, progress, config, 'hosting');
    await afterPublish(snapshot, config, 'hosting', { hostingComplete: true });
    this.state = {
      kind: 'committed',
      id: progress.id,
      sha: '',
      url: '',
      github: 'skipped',
      deployment: 'live',
      ...customHandoff(config, 'hosting'),
    };
    return this.state;
  }
  private async confirmDeployment(sha: string, progress: Extract<PublishState, { kind: 'building' }>) {
    this.state = { ...progress, stage: 'deploying' };
    try {
      return (await this.deploy?.(sha)) ?? 'pending';
    } catch (error: unknown) {
      publishFailure(error);
      return 'pending';
    }
  }
  private async cleanPublishedAssets(files: readonly PublishedFile[], sha: string): Promise<Described | undefined> {
    try {
      const warning = (await this.cleanup?.(files, sha))?.warning;
      // The storage cleanup writes its own sentence (already in the server's language), so it has no reference here.
      return warning === undefined ? undefined : { message: warning };
    } catch (error: unknown) {
      publishFailure(error);
      return described('publish.studio.error.cleanupRetry');
    }
  }
}

function productionEnvironment(target: PublishTarget): Readonly<Record<string, string>> {
  return { STACKI_PUBLISH_TARGET: target, STACKI_PUBLISH_ENV: 'production' };
}

/** For a custom host: how far Studio saw the publish go, so nothing says the site is live. */
function customHandoff(config: PublishConfig, target: PublishTarget): { readonly custom?: 'github' | 'script' } {
  if (config.customHosting === undefined) {
    return {};
  }
  return { custom: target !== 'github' && config.customHosting.deploy === 'script' ? 'script' : 'github' };
}

export async function runBuild(root: string): Promise<void> {
  // A bounded child heap leaves room for the preview and Git on the standard-2 container.
  await runPublishScripts(root, ['build'], { NODE_OPTIONS: '--max-old-space-size=2048', STACKI_PUBLISH_ENV: 'production' });
}
export function githubFromEnvironment(root?: string) {
  const backend = process.env['STUDIO_BACKEND_URL'];
  const token = process.env['STUDIO_CONTAINER_TOKEN'];
  if (backend && token) {
    return new NativeRepository(new RemoteRepository(backend, token, root), root);
  }
  const appId = process.env['GITHUB_APP_ID'];
  const installationId = process.env['GITHUB_INSTALLATION_ID'];
  const privateKey = process.env['GITHUB_PRIVATE_KEY'];
  const repository = process.env['GITHUB_REPOSITORY'];
  if (!appId || !installationId || !privateKey || !repository) {
    return undefined;
  }
  return new NativeRepository(
    new GitHubRepository({
      appId,
      installationId,
      privateKey,
      repository,
      branch: process.env['GITHUB_BRANCH'] ?? 'main',
    }),
    root,
  );
}

async function afterPublish(snapshot: string, config: PublishConfig, target: PublishTarget, options: { readonly hostingComplete: boolean }) {
  try {
    await runPublishScripts(snapshot, config.afterPublish, productionEnvironment(target));
  } catch (error: unknown) {
    const failure = publishFailure(error);
    const problem: Described = failure.ok ? { message: '' } : { message: failure.error.message, messageRef: failure.error.messageRef };
    // The completed-hosting note is a sentence of its own around the failure text, which is English as received.
    const done = config.customHosting === undefined ? 'publish.studio.error.hostingDoneThen' : 'publish.custom.scriptDoneThen';
    throw new PublishFailure(options.hostingComplete ? described(done, { message: problem.message }) : problem);
  }
}
