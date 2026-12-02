// The Page settings dialog's Rendering field: one dropdown with "Build once (SSG)" and "Build on each visit (SSR)",
// each with a plain-words tooltip. Choosing the other mode writes it at once (one undo step); choosing "each visit"
// in a site with no adapter opens the "Add a server adapter" dialog instead, and nothing changes unless that is
// confirmed. A mode the page cannot take is listed but not choosable, with the reason beneath it. A page whose mode
// is set in code shows a "Set in code" badge with the reason as its tooltip: the editor never rewrites code.
import { useState } from 'react';
import { renderingChoices, type ModeChoice, type RenderingMode, type RenderingRefusal } from '../../../../shared/properties/pageRendering';
import type { ScanPage } from '../../../../shared/properties/projectScan';
import { useTranslate, useTranslateDescribed } from '../../../lib/i18n/useTranslate';
import Dropdown, { type DropdownOption } from '../../../ui/Dropdown';
import { reportErrorToast } from '../../../ui/errorNotices';
import { FileIcon, ServerIcon } from '../../../ui/Icons';
import TipAnchor from '../../../ui/TipAnchor';
import { AdapterDialog } from './AdapterDialog';
import type { PageRenderingHost } from './renderingHost';
import './pageRendering.css';

type Translate = ReturnType<typeof useTranslate>;

export function RenderingField({ page, host, disabled }: { readonly page: ScanPage; readonly host: PageRenderingHost; readonly disabled: boolean }) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const [busy, setBusy] = useState(false);
  const [adapting, setAdapting] = useState(false);
  const choices = renderingChoices({ name: page.name, rendering: page.rendering ?? 'static', hasStaticPaths: page.staticPaths ?? false }, host.project);
  if (choices.current === 'unknown') {
    return <Badge label={translate('pages.rendering.code')} tip={translate('pages.rendering.codeTip')} />;
  }
  if (choices.static.kind === 'refused' && choices.server.kind === 'refused' && choices.static.reason === 'not-astro') {
    return <Badge label={modeLabel(choices.current, translate)} tip={refusalText('not-astro', translate)} />;
  }
  const current = choices.current;
  const choose = async (mode: RenderingMode): Promise<void> => {
    const choice = mode === 'static' ? choices.static : choices.server;
    if (mode === current || busy) {
      return;
    }
    if (choice.kind === 'needs-adapter') {
      setAdapting(true);
      return;
    }
    if (choice.kind === 'refused') {
      return;
    }
    setBusy(true);
    const done = await host.set(mode);
    setBusy(false);
    if (!done.ok) {
      reportErrorToast(translateDescribed(done.error));
    }
  };
  const options: readonly DropdownOption<RenderingMode>[] = [modeOption('static', choices.static, translate), modeOption('server', choices.server, translate)];
  return (
    <>
      <Dropdown
        className="page-rendering-mode"
        ariaLabel={translate('pages.rendering.label')}
        value={current}
        options={options}
        optionLayout="stacked"
        disabled={disabled || busy}
        onChange={(mode) => void choose(mode)}
      />
      {adapting && <AdapterDialog host={host} close={() => setAdapting(false)} />}
    </>
  );
}

function Badge({ label, tip }: { readonly label: string; readonly tip: string }) {
  return (
    <TipAnchor text={tip}>
      <span className="page-settings-badge" tabIndex={0}>
        {label}
      </span>
    </TipAnchor>
  );
}

// A row: its label, its plain-words tooltip, and when it cannot be chosen here, the reason beneath it.
function modeOption(mode: RenderingMode, choice: ModeChoice, translate: Translate): DropdownOption<RenderingMode> {
  const option = {
    value: mode,
    label: modeLabel(mode, translate),
    title: mode === 'static' ? translate('pages.rendering.static.tip') : translate('pages.rendering.server.tip'),
    icon: mode === 'static' ? <FileIcon size={13} /> : <ServerIcon size={13} />,
  };
  return choice.kind === 'refused' ? { ...option, disabled: true, description: refusalText(choice.reason, translate) } : option;
}

export function modeLabel(mode: RenderingMode, translate: Translate): string {
  return mode === 'static' ? translate('pages.rendering.static') : translate('pages.rendering.server');
}

function refusalText(reason: RenderingRefusal, translate: Translate): string {
  switch (reason) {
    case 'code':
      return translate('pages.rendering.codeTip');
    case 'not-astro':
      return translate('pages.rendering.error.notAstro');
    case 'needs-paths':
      return translate('pages.rendering.needsPathsTip');
    case 'adapter-code':
      return translate('pages.rendering.adapterCode');
    default: {
      const exhaustive: never = reason;
      return exhaustive;
    }
  }
}
