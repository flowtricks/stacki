// One collapsible section of the Frontmatter manager: its heading with a count, its rows (drag to reorder through
// the shared reorder hook), the rows past the shown bound behind "Show N more", and its Add button last. The
// sections are set apart by spacing, their rows by fills (panelSection.css, frontmatterManager.css).
import { useEffect, useState, type HTMLAttributes, type ReactNode, type RefCallback } from 'react';
import { PanelSection } from '../../../ui/PanelSection';
import TipAnchor from '../../../ui/TipAnchor';
import useListReorder from '../../../ui/useListReorder';
import { PlusIcon } from '../../../ui/Icons';
import { useTranslate } from '../../../lib/i18n/useTranslate';

export interface RowReorder {
  readonly rowProps: HTMLAttributes<HTMLElement> & { readonly ref: RefCallback<HTMLElement> };
  readonly className: string;
}

export interface ManagedSectionProps<Row> {
  readonly id: string;
  readonly title: string;
  /** The icon of the kind the rows are, as the rail and the rows draw it. */
  readonly icon: ReactNode;
  readonly rows: readonly Row[];
  /** Rows drawn before "Show N more". */
  readonly shownMax: number;
  /** Rows past the manager's bounds, which only the code lists. */
  readonly omitted: number;
  readonly openAtFirst: boolean;
  /** A number that grows each time something asks this section to show itself (a data picker's Edit row): it opens. */
  readonly openWhen?: number | undefined;
  readonly renderRow: (row: Row, index: number, reorder: RowReorder | undefined) => ReactNode;
  /** Undefined when the rows cannot be reordered here (read-only, or a single row). */
  readonly onMove: ((source: number, target: number) => void) | undefined;
  readonly add: { readonly label: string; readonly onAdd: (anchor: HTMLElement) => void } | undefined;
  /** Drawn after the rows, before Add: a picker, a group's own rows. */
  readonly children?: ReactNode;
}

export default function ManagedSection<Row>(props: ManagedSectionProps<Row>) {
  const translate = useTranslate();
  const [open, setOpen] = useState(props.openAtFirst);
  const [shown, setShown] = useState(props.shownMax);
  const { openWhen } = props;
  useEffect(() => {
    if (openWhen !== undefined) {
      setOpen(true);
    }
  }, [openWhen]);
  const visible = props.rows.slice(0, shown);
  const reorder = useListReorder({
    count: visible.length,
    disabled: props.onMove === undefined,
    onMove: (source, target) => props.onMove?.(source, target),
  });
  const hidden = props.rows.length - visible.length;
  return (
    <PanelSection
      id={props.id}
      title={props.title}
      icon={props.icon}
      count={props.rows.length + props.omitted}
      open={open}
      onToggle={() => setOpen((current) => !current)}
    >
      <div className="fm-section-rows">
        {visible.map((row, index) =>
          props.renderRow(row, index, props.onMove === undefined ? undefined : { rowProps: reorder.rowProps(index), className: reorder.rowClass(index) }),
        )}
        {hidden > 0 && (
          <button type="button" className="fm-more" onClick={() => setShown((current) => current + props.shownMax)}>
            {translate('frontmatter.showMore', { count: Math.min(hidden, props.shownMax) })}
          </button>
        )}
        {props.omitted > 0 && (
          <TipAnchor text={translate('frontmatter.omitted', { count: props.omitted })} className="fm-omitted">
            <span className="fm-omitted-count">+{props.omitted}</span>
          </TipAnchor>
        )}
        {props.children}
        {props.add !== undefined && <AddButton add={props.add} />}
      </div>
    </PanelSection>
  );
}

function AddButton({ add }: { readonly add: NonNullable<ManagedSectionProps<unknown>['add']> }) {
  return (
    <button type="button" className="fm-add" onClick={(event) => add.onAdd(event.currentTarget)}>
      <PlusIcon size={12} />
      {add.label}
    </button>
  );
}
