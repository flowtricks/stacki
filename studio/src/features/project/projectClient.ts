import { studioTranslate, studioTranslateRef } from '../../shared/studioTranslate';
import { parseOptionalMessageRef } from '../../../vendor/stacki/shared/core/i18n/messageReference';
import { parseRenameFolders } from '../../../vendor/stacki/shared/properties/pageRenameConflicts';
import { parseWorkspaceId } from '../../shared/workspaceIdentity';
import { parseScanPages, type ScanPage } from '../../../vendor/stacki/shared/properties/projectScan';
import { parseProjectRendering, type ProjectRendering } from '../../../vendor/stacki/shared/properties/pageRendering';
import { parseNumericBindings, type NumericStyleBinding } from '../preview/numericStyleProtocol';
import { responseError, StudioRequestError } from './responseError';
import { parseField, type PropField } from '../../../vendor/stacki/shared/properties/propSchema';
import { beginOperation } from '../session/activity';
import { record, string } from '../../shared/validation';
import { componentFile } from '../../../vendor/stacki/shared/properties/componentDefaults';
import { parseComponentOrigin, type ComponentOrigin } from '../../../vendor/stacki/shared/properties/componentSources';
import { parseLengthUnit, type LengthUnit } from '../../../vendor/stacki/shared/properties/lengthUnit';

export interface Component {
  readonly origin?: ComponentOrigin;
  readonly importPath?: string;
  readonly numericStyles?: readonly NumericStyleBinding[];
  readonly renderTag?: { readonly tag?: string; readonly prop?: string };
  readonly file: string;
  readonly name: string;
  /** In one of the project's layout folders (.stacki/folders.json; by default src/layouts). */
  readonly isLayout?: true;
  /** The Components panel group, when the project chose its component folders. */
  readonly folder?: string;
  readonly fields: PropField[];
  readonly slots: string[];
  readonly slotText?: boolean;
  /** Whether it forwards arbitrary attributes (`...rest` on Astro.props), so its instances show Attributes. */
  readonly hasRest?: boolean;
  readonly setHtml?: boolean;
  readonly htmlProps?: readonly string[];
  /** The `htmlProps` written where only inline content is valid (shared ScanComponent.inlineHtmlProps). */
  readonly inlineHtmlProps?: readonly string[];
  /** The tag its Props takes attributes from (`extends HTMLAttributes<"img">`): its instances' attribute names are checked against it. */
  readonly extendsTag?: string;
}
export interface Project {
  readonly workspaceId?: string;
  readonly name: string;
  readonly pages: string[];
  readonly pageFolders?: readonly string[];
  readonly pageMetadata?: readonly ScanPage[];
  readonly collections: string[];
  readonly assets: string[];
  /** Whether the project's Astro turns an imported SVG file into a component; absent from an older server, and when it does not. */
  readonly svgComponents?: true;
  readonly components: Component[];
  readonly classes: string[];
  /** What the style panel writes lengths in (the same scan Desktop runs). Absent → px. */
  readonly lengthUnit?: LengthUnit;
  /** How astro.config builds pages (shared/properties/pageRendering.ts); absent from an older server. */
  readonly rendering?: ProjectRendering;
}
let requestWorkspace = '';
let workspaceRevision = 0;
export async function request(url: string, options?: RequestInit): Promise<unknown> {
  const finish = beginOperation();
  const revision = workspaceRevision;
  try {
    const response = await fetch(url, {
      ...options,
      headers: {
        ...Object.fromEntries(new Headers(options?.headers)),
        'x-studio-workspace': requestWorkspace,
      },
      signal: options?.signal ?? AbortSignal.timeout(240_000),
    });
    if (!response.headers.get('Content-Type')?.includes('application/json')) {
      throw responseError(response);
    }
    const data: unknown = await response.json();
    if (response.ok && revision === workspaceRevision && (url.startsWith('/studio/api/git/') || url === '/studio/api/pages/rename')) {
      const identity = response.headers.get('x-studio-workspace');
      if (identity) {
        const parsed = parseWorkspaceId(identity) ?? '';
        if (parsed !== requestWorkspace) {
          requestWorkspace = parsed;
          workspaceRevision++;
        }
      }
    }
    if (!response.ok) {
      // A server refusal with a message reference is shown in the language on screen; without one (or an unknown key) its English text shows.
      throw new StudioRequestError(
        studioTranslateRef(string(record(data)['error'] ?? responseError(response).message), parseOptionalMessageRef(record(data)['messageRef'])),
        response.status,
      );
    }
    return data;
  } catch (error) {
    if (error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError')) {
      throw new StudioRequestError(studioTranslate('studio.request.interrupted'), 0);
    }
    throw error;
  } finally {
    finish();
  }
}
function strings(input: unknown): string[] {
  if (!Array.isArray(input)) {
    throw new Error('Invalid list');
  }
  return input.map((item) => string(item));
}
export async function loadProject(signal?: AbortSignal): Promise<Project> {
  const revision = workspaceRevision;
  const project = parseProject(await request('/studio/api/project', signal ? { signal } : undefined));
  if (revision !== workspaceRevision) {
    throw new StudioRequestError(studioTranslate('studio.request.branchChanged'), 409);
  }
  requestWorkspace = project.workspaceId ?? '';
  return project;
}

export function parseProject(input: unknown): Project {
  const data = record(input);
  if (!Array.isArray(data['components'])) {
    throw new Error('Missing components');
  }
  const components = data['components'].map((input) => {
    const item = record(input);
    if (!Array.isArray(item['fields'])) {
      throw new Error('Invalid fields');
    }
    if (item['slotText'] !== undefined && typeof item['slotText'] !== 'boolean') {
      throw new Error('Invalid default slot type');
    }
    const htmlProps = item['htmlProps'];
    if (htmlProps !== undefined && (!Array.isArray(htmlProps) || !htmlProps.every((name) => typeof name === 'string'))) {
      throw new Error('Invalid set:html props');
    }
    const inlineHtmlProps = item['inlineHtmlProps'];
    if (inlineHtmlProps !== undefined && (!Array.isArray(inlineHtmlProps) || !inlineHtmlProps.every((name) => typeof name === 'string'))) {
      throw new Error('Invalid inline set:html props');
    }
    if (item['setHtml'] !== undefined && typeof item['setHtml'] !== 'boolean') {
      throw new Error('Invalid set:html flag');
    }
    if (item['hasRest'] !== undefined && typeof item['hasRest'] !== 'boolean') {
      throw new Error('Invalid rest attributes flag');
    }
    const extendsTag = item['extendsTag'] === undefined ? undefined : string(item['extendsTag'], 128);
    if (extendsTag !== undefined && !/^[a-z][a-z0-9-]*$/.test(extendsTag)) {
      throw new Error('Invalid attributes tag');
    }
    return {
      file: componentFile(item['file']),
      origin: parseComponentOrigin(item['origin']),
      ...(item['importPath'] === undefined ? {} : { importPath: string(item['importPath']) }),
      name: string(item['name']),
      ...parseLayoutFlag(item['isLayout']),
      ...(item['folder'] === undefined ? {} : { folder: string(item['folder']) }),
      fields: item['fields'].map((field) => parseField(field, 'component')),
      slots: strings(item['slots']),
      numericStyles: parseNumericBindings(item['numericStyles']),
      slotText: item['slotText'] === true,
      hasRest: item['hasRest'] === true,
      setHtml: item['setHtml'] === true,
      ...(Array.isArray(htmlProps) ? { htmlProps: htmlProps.filter((name): name is string => typeof name === 'string') } : {}),
      ...(Array.isArray(inlineHtmlProps) ? { inlineHtmlProps: inlineHtmlProps.filter((name): name is string => typeof name === 'string') } : {}),
      ...(extendsTag === undefined ? {} : { extendsTag }),
      ...parseRenderTag(item['renderTag']),
    };
  });
  const workspaceId = parseWorkspaceId(data['workspaceId']);
  return {
    name: string(data['name']),
    ...(workspaceId === undefined ? {} : { workspaceId }),
    pages: strings(data['pages']),
    pageFolders: parseRenameFolders(data['pageFolders'] ?? []),
    pageMetadata: parseScanPages(data['pageMetadata'] ?? []),
    collections: strings(data['collections']),
    assets: strings(data['assets']),
    ...(data['svgComponents'] === true ? { svgComponents: true as const } : {}),
    classes: strings(data['classes']),
    components,
    ...(data['lengthUnit'] === undefined ? {} : { lengthUnit: parseLengthUnit(data['lengthUnit']) }),
    ...(data['rendering'] === undefined ? {} : { rendering: parseProjectRendering(data['rendering']) }),
  };
}
function parseLayoutFlag(input: unknown): Pick<Component, 'isLayout'> {
  if (input === undefined) {
    return {};
  }
  if (input !== true) {
    throw new Error('Invalid layout flag');
  }
  return { isLayout: true };
}
function parseRenderTag(input: unknown): Pick<Component, 'renderTag'> {
  if (input === undefined) {
    return {};
  }
  const value = record(input);
  return {
    renderTag: {
      ...(value['tag'] === undefined ? {} : { tag: string(value['tag']) }),
      ...(value['prop'] === undefined ? {} : { prop: string(value['prop']) }),
    },
  };
}
export function routeFor(file: string) {
  if (isDefaultsCanvas(file)) {
    return defaultsCanvasRoute(file);
  }
  const relative = file
    .replace(/^src\/pages\//, '')
    .replace(/\.(astro|md|mdx)$/, '')
    .replace(/(^|\/)index$/, '');
  return '/' + relative;
}
import { isDefaultsCanvas, defaultsCanvasRoute } from '../../../vendor/stacki/shared/properties/defaultsCanvas';
