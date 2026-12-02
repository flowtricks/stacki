// A structured change turned into the new text of the one file it belongs to. Which file that is follows from
// how the project makes its robots.txt or sitemap, never from the request.
import { err, ok, type Result } from '../../../shared/core/result';
import type { SeoError } from '../../../shared/properties/seo/seoContract';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';
import { parseRobots, printRobots } from '../../../shared/properties/seo/robots/robotsDocument';
import { applyRobotsEdit, type RobotsEdit } from '../../../shared/properties/seo/robots/robotsEdits';
import type { SitemapEdit } from '../../../shared/properties/seo/sitemap/sitemapEdits';
import { changedList, parseSitemapSettings, printSitemapSettings } from '../../../shared/properties/seo/sitemap/sitemapRules';
import { addSitemapUrls, parseSitemapFile, removeSitemapUrls, setSitemapField } from '../../../shared/properties/seo/sitemap/sitemapXml';
import type { RobotsDescription } from './robotsState';
import { routeChange } from './robotsRouteChange';
import { setConfigAddresses, setSitemapOption } from './sitemapConfigEdit';
import type { SitemapDescription } from './sitemapState';
import type { SiteModel } from './siteModel';
import type { SeoFileChange } from './seoFiles';
import type { SeoFilePort } from './seoStore';

type Planned = Result<SeoFileChange, SeoError>;

const refused = (code: SeoError['code']): Planned => err({ code });

// `failure` is what to answer when the change has no result for this text.
async function edited(
  port: SeoFilePort,
  target: { readonly file: string; readonly failure: SeoError['code'] },
  change: (text: string) => string | undefined,
): Promise<Planned> {
  const { file, failure } = target;
  const before = await port.read(file);
  if (before === undefined) {
    return refused('not-found');
  }
  let after: string | undefined;
  try {
    after = change(before);
  } catch {
    return refused('unreadable');
  }
  if (after === undefined) {
    return refused(failure);
  }
  return after.length > SEO_LIMITS.fileCharsMax ? refused('too-large') : ok({ file, before, after });
}

export function planRobotsChange(port: SeoFilePort, model: SiteModel, description: RobotsDescription, edit: RobotsEdit): Promise<Planned> {
  const file = description.dataFile;
  if (file === undefined) {
    return Promise.resolve(refused('unreadable'));
  }
  if (description.view.kind === 'file' && description.view.editing === 'route') {
    return edited(port, { file, failure: 'invalid' }, (text) => routeChange(text, model.site, edit));
  }
  return edited(port, { file, failure: 'changed' }, (text) => {
    const next = applyRobotsEdit(parseRobots(text), edit);
    return next.ok ? printRobots(next.value) : undefined;
  });
}

function settingsChange(text: string, edit: SitemapEdit): string | undefined {
  const settings = parseSitemapSettings(text);
  if (edit.op === 'rules') {
    return printSitemapSettings(text, { ...settings, exclude: changedList(settings.exclude, edit.add, edit.remove) });
  }
  if (edit.op === 'addresses') {
    return printSitemapSettings(text, { ...settings, extraUrls: changedList(settings.extraUrls, edit.add, edit.remove) });
  }
  return undefined;
}

function staticChange(text: string, edit: SitemapEdit): string | undefined {
  let next: string;
  if (edit.op === 'addresses') {
    next = addSitemapUrls(removeSitemapUrls(text, new Set(edit.remove)), edit.add);
  } else if (edit.op === 'entry') {
    next = setSitemapField(text, edit.url, edit.field, edit.value);
  } else {
    return undefined;
  }
  // The result must still read as a sitemap before it replaces the file.
  parseSitemapFile(next);
  return next;
}

export function planSitemapChange(port: SeoFilePort, model: SiteModel, description: SitemapDescription, edit: SitemapEdit): Promise<Planned> {
  const view = description.view;
  if (view.kind === 'file') {
    return edited(port, { file: view.file, failure: 'invalid' }, (text) => staticChange(text, edit));
  }
  if (view.kind !== 'integration') {
    return Promise.resolve(refused('unreadable'));
  }
  const settings = description.settingsFile;
  const inSettings = (edit.op === 'rules' && view.exclude === 'ready') || (edit.op === 'addresses' && view.extra === 'settings');
  if (inSettings && settings !== undefined) {
    return edited(port, { file: settings, failure: 'invalid' }, (text) => settingsChange(text, edit));
  }
  const config = model.configFile;
  if (config === undefined) {
    return Promise.resolve(refused('not-found'));
  }
  if (edit.op === 'option') {
    return edited(port, { file: config, failure: 'unusual-config' }, (text) => setSitemapOption(text, edit.name, edit.value));
  }
  if (edit.op === 'addresses' && view.extra === 'config') {
    return edited(port, { file: config, failure: 'unusual-config' }, (text) => setConfigAddresses(text, edit.add, edit.remove));
  }
  return Promise.resolve(refused('unusual-config'));
}
