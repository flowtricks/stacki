// The `{}` button: the one way, everywhere in Desktop and Studio, to show or open the code behind a panel, a section or a
// field. It is the Props panel's `{}` beside a prop's name (the reference the owner chose), drawn once here so every
// other `{}` (the MCP, Site, Config, Redirects, Fonts and Page headers, the CMS form head, a setting's trace, a data
// row) has its size, glyph, hit area, colours, states and tooltip. Why one component: the copies had drifted into four
// sizes and three looks (a 26px filled square in the Settings headers beside a 16px quiet glyph in Props).
//
// The look lives in src/app/styles.css under `.prop-expr-toggle`, the class this component owns; context rules there
// and in feature sheets only place it (margins) or brighten it while its row is hovered. The tooltip is the native
// `title`, as the reference's is, so the button must not sit inside a TipAnchor (nativeTitleCollision.test.ts).
// test/renderer/ui/codeBraceButtonOnly.test.ts fails when a `{}` button is drawn anywhere but here.
import type { MouseEvent } from 'react';
import { assert } from '../../shared/core/assert';
import { BracesIcon } from './Icons';

/** The glyph's size in px. The box is this plus 3px of padding on each side: 18px square. */
export const CODE_BRACE_ICON_PX = 12;

/**
 * The class that draws the `{}` box. Exported for an icon button that stands beside a `{}` and must share its box,
 * centre and hover exactly (a host's toggle in a prop's label, PropFieldLabel.tsx; the Sitemap header's "View file"
 * and `⋯`), so a row's icon buttons never come in two sizes; never for another `{}`, which is this component.
 */
export const CODE_BRACE_BOX_CLASS = 'prop-expr-toggle';

/**
 * How the button answers a press. `refused`: it stays focusable and its tip says why, but it is announced as disabled
 * (`aria-disabled`); the caller's handler still runs and decides. `disabled`: the native disabled button.
 */
export type CodeBraceAvailability = 'enabled' | 'refused' | 'disabled';

export interface CodeBraceButtonProps {
  /** The button's accessible name; also its tooltip unless `tip` is given. */
  readonly label: string;
  /** The tooltip when it should differ from the name, usually what a press does next ("Use the controls"). */
  readonly tip?: string | undefined;
  /** A switch's state: true while the code is the thing shown. Leave it out for a button that only opens code. */
  readonly pressed?: boolean | undefined;
  readonly availability?: CodeBraceAvailability | undefined;
  /** Placement only (margins, order in a row); never a look of its own. */
  readonly className?: string | undefined;
  /** A `data-*` attribute name set to "" for tests and focus restoration, such as `data-mcp-code-toggle`. */
  readonly marker?: `data-${string}` | undefined;
  readonly onMouseDown?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined;
  readonly onClick: (event: MouseEvent<HTMLButtonElement>) => void;
}

export function CodeBraceButton(props: CodeBraceButtonProps) {
  const { label, tip, pressed, availability = 'enabled', className, marker, onMouseDown, onClick } = props;
  assert(label.trim().length > 0, 'CodeBraceButton: the label is not empty');
  assert(tip === undefined || tip.trim().length > 0, 'CodeBraceButton: a given tip is not empty');
  const classes = [CODE_BRACE_BOX_CLASS, ...(pressed === true ? ['on'] : []), ...(className === undefined ? [] : [className])];
  const markerAttribute = marker === undefined ? {} : { [marker]: '' };
  return (
    <button
      type="button"
      className={classes.join(' ')}
      data-tooltip={tip ?? label}
      aria-label={label}
      aria-pressed={pressed}
      aria-disabled={availability === 'refused'}
      disabled={availability === 'disabled'}
      {...markerAttribute}
      onMouseDown={onMouseDown}
      onClick={onClick}
    >
      <BracesIcon size={CODE_BRACE_ICON_PX} />
    </button>
  );
}

/**
 * The `{}` drawn as a mark inside a control that is itself the button (a condition chip that opens its code): the same
 * box and glyph, hidden from assistive technology because the control around it already says what it does.
 */
export function CodeBraceMark({ className }: { readonly className?: string | undefined }) {
  const classes = [CODE_BRACE_BOX_CLASS, ...(className === undefined ? [] : [className])];
  return (
    <span className={classes.join(' ')} aria-hidden="true">
      <BracesIcon size={CODE_BRACE_ICON_PX} />
    </span>
  );
}
