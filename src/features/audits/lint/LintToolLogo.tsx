// The marks of the lint tools, beside their names wherever a tool is named in a header or row (the panel's
// tool rows, the recommended picker, the install review). They are the one owner-approved exception to "every icon
// comes from the Central icon set": a tool's own mark tells the three apart at a glance, which no generic glyph does.
// Only these three; any other icon still comes from Central.
//
// Source: simple-icons 16.37.0 (CC0-1.0), icons/eslint.svg, icons/stylelint.svg and icons/lighthouse.svg, copied on
// 2026-12-06 after checking each is a plain svg with one path and no script, handler or external reference. Only the
// path strings (24 x 24 viewBox) are vendored; the package is not a dependency (AGENTS.md section 17). Trademarks
// belong to their owners and are used only to name the tool.
//
// Oxlint has no approved mark: it shows the Central set's braces icon (code), in the text colour, until the owner
// approves one. Nothing of Oxlint's own artwork is drawn or vendored.
//
// The colour is set per tool in lint.css (`.lint-tool-logo.<tool>`), not here, so contrast is tuned in one place: the
// marks are drawn in `currentColor`. The name beside a mark is the accessible text, so the mark is aria-hidden.
import type { LintTool } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import { BracesIcon } from '../../../ui/Icons';

// i18n-ignore-file: brand marks carry no words.
const LOGO_PATHS: Readonly<Record<Exclude<LintTool, 'oxlint'>, string>> = {
  eslint:
    'M7.257 9.132L11.816 6.5a.369.369 0 0 1 .368 0l4.559 2.632a.369.369 0 0 1 .184.32v5.263a.37.37 0 0 1-.184.319l-4.559 2.632a.369.369 0 0 1-.368 0l-4.559-2.632a.369.369 0 0 1-.184-.32V9.452a.37.37 0 0 1 .184-.32M23.852 11.53l-5.446-9.475c-.198-.343-.564-.596-.96-.596H6.555c-.396 0-.762.253-.96.596L.149 11.509a1.127 1.127 0 0 0 0 1.117l5.447 9.398c.197.342.563.517.959.517h10.893c.395 0 .76-.17.959-.512l5.446-9.413a1.069 1.069 0 0 0 0-1.086m-4.51 4.556a.4.4 0 0 1-.204.338L12.2 20.426a.395.395 0 0 1-.392 0l-6.943-4.002a.4.4 0 0 1-.205-.338V8.08c0-.14.083-.269.204-.338L11.8 3.74c.12-.07.272-.07.392 0l6.943 4.003a.4.4 0 0 1 .206.338z',
  stylelint:
    'M3.415.549L0 3.712 2.242 5.65.547 7.483l11.176 15.909h.114c-2.625-9.386-2.55-9.428-4.446-16.12l-.456.263c-.248.143-.451.026-.451-.26V4.084C5.98 2.321 5.586.958 5.47.549zm15.115 0c-.116.41-.51 1.772-1.014 3.535v3.191c0 .286-.203.403-.45.26l-.457-.264c-1.897 6.693-1.821 6.735-4.446 16.12-.017.07.06.09.114 0L23.453 7.484 21.757 5.65 24 3.712 20.585.549zm-11.496.75c-.118.007-.2.105-.2.271v5.127c0 .242.172.34.38.22l3.068-1.772a.336.336 0 01-.086-.222V3.287c0-.067.021-.129.056-.182L7.215 1.35a.333.333 0 00-.18-.051zm9.939 0a.331.331 0 00-.18.052l-3.038 1.753a.33.33 0 01.057.183v1.636a.335.335 0 01-.088.223l3.068 1.77c.21.122.38.023.38-.218V1.57c0-.166-.08-.264-.199-.27zm-6.35 1.863c-.101 0-.183.056-.183.125v1.636c0 .069.082.125.183.125h2.761c.101 0 .184-.056.184-.125V3.287c0-.07-.083-.125-.184-.125zm1.294 3.642a.829.829 0 00-.83.83.829.829 0 00.83.828.829.829 0 00.829-.829.829.829 0 00-.83-.829zm-.01 4.93a.829.829 0 00-.82.829.829.829 0 00.83.829.829.829 0 00.828-.83.829.829 0 00-.829-.828.829.829 0 00-.009 0zm.01 4.93a.829.829 0 00-.83.828.829.829 0 00.83.83.829.829 0 00.829-.83.829.829 0 00-.83-.829z',
  lighthouse: 'M12 0l5.5 3.5v5H20v3h-2.25l2 12.5H4.25l2-12.5H4v-3h2.5V3.53zm2.94 13.25l-6.22 2.26L8 20.04l7.5-2.75zM12 3.56L9.5 5.17V8.5h5V5.15Z',
};

/** A lint tool's own mark, in the tool's colour (lint.css), decorative beside the tool's name. */
export function LintToolLogo(props: { readonly tool: LintTool; readonly size: number }) {
  if (props.tool === 'oxlint') {
    return (
      <span className="lint-tool-logo oxlint" data-tool-logo="oxlint" aria-hidden="true">
        {/* The Central icon rounds its size up to a grid; the marks beside it are drawn at exactly this size. */}
        <BracesIcon size={props.size} style={{ width: props.size, height: props.size }} />
      </span>
    );
  }
  return (
    <svg
      className={`lint-tool-logo ${props.tool}`}
      data-tool-logo={props.tool}
      width={props.size}
      height={props.size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d={LOGO_PATHS[props.tool]} />
    </svg>
  );
}
