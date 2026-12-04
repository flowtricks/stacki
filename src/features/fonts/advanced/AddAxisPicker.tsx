// "Add an axis", one custom dropdown in the Props-panel field style. When the font's own axes are known
// (supportModel.ts), it lists exactly those not listed yet, custom ones included, each with its real range; there is
// nothing else to add. While they are unknown, it lists the registered axes (Weight, Width, Optical size, Slant,
// Italic) and, as its last row, "Custom axis…", which turns into a four-letter tag field in place (the dropdown's own
// create row; a refused tag says why there, never in a paragraph). Shared by the variable axes and the variation
// settings, which add axes the same way.
import { isAxisTag } from '../../../../shared/properties/fonts/fontAdvanced';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import Dropdown from '../../../ui/Dropdown';
import type { AxisCapability } from '../../../../shared/properties/fonts/fontCapabilities';
import { axisInfo, axisSuggestions } from './axisModel';
import type { Offer } from './supportModel';

const PICK = '';
/** An OpenType tag is four characters. */
const TAG_CHARS = 4;

export function AddAxisPicker({
  taken,
  axes,
  disabled,
  onAdd,
}: {
  readonly taken: readonly string[];
  /** The font's own axes, when known. */
  readonly axes: Offer<AxisCapability>;
  readonly disabled: boolean;
  readonly onAdd: (tag: string) => void;
}) {
  const translate = useTranslate();
  if (axes.kind === 'known') {
    const left = axes.values.filter((axis) => !taken.includes(axis.tag));
    if (left.length === 0) {
      return undefined;
    }
    return (
      <Dropdown<string>
        ariaLabel={translate('fonts.advanced.addAxis')}
        className="fonts-add-axis"
        value={PICK}
        disabled={disabled}
        options={[
          { value: PICK, label: translate('fonts.advanced.addAxis'), dim: true, pinned: true },
          ...left.map((axis) => {
            const info = axisInfo(axis.tag);
            return {
              value: axis.tag,
              label: info === undefined ? axis.tag : translate(info.name),
              hint: `${axis.tag} ${String(axis.min)}–${String(axis.max)}`,
            };
          }),
        ]}
        onChange={(tag) => {
          if (tag !== PICK) {
            onAdd(tag);
          }
        }}
      />
    );
  }
  const suggestions = axisSuggestions(taken);
  return (
    <Dropdown<string>
      ariaLabel={translate('fonts.advanced.addAxis')}
      className="fonts-add-axis"
      value={PICK}
      disabled={disabled}
      options={[
        { value: PICK, label: translate('fonts.advanced.addAxis'), dim: true, pinned: true },
        ...suggestions.map((axis) => ({ value: axis.tag, label: translate(axis.name), hint: axis.tag })),
      ]}
      createRow={{
        label: translate('fonts.advanced.customAxis'),
        placeholder: translate('fonts.advanced.tagHelp'),
        validate: (text) => {
          const tag = text.trim();
          if (tag.length !== TAG_CHARS || !isAxisTag(tag)) {
            return translate('fonts.advanced.tagProblem');
          }
          return taken.includes(tag) ? translate('fonts.advanced.problem.duplicate') : undefined;
        },
        onCreate: (text) => text.trim(),
      }}
      onChange={(tag) => {
        if (tag !== PICK) {
          onAdd(tag);
        }
      }}
    />
  );
}
