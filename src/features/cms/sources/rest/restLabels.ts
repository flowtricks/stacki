// The REST step's words for values: field types, where a key goes, and a refused key name or value as one sentence.
import { typesForKind, type RestFieldType } from '../../../../../shared/properties/cmsSources/rest/restDetect';
import type { KeyProblem, RestKeyPlacement } from '../../../../../shared/properties/cmsSources/rest/restKey';
import { REST_KEY_PLACEMENTS } from '../../../../../shared/properties/cmsSources/rest/restKey';
import type { RestFieldKind } from '../../../../../shared/properties/cmsSources/rest/restPick';
import type { Translator } from '../../../../lib/i18n/localeContext';
import type { DropdownOption } from '../../../../ui/Dropdown';

export function restTypeLabel(type: RestFieldType, translate: Translator): string {
  switch (type) {
    case 'text':
      return translate('cmsRest.type.text');
    case 'long-text':
      return translate('cmsRest.type.longText');
    case 'number':
      return translate('cmsRest.type.number');
    case 'boolean':
      return translate('cmsRest.type.boolean');
    case 'date':
      return translate('cmsRest.type.date');
    case 'link':
      return translate('cmsRest.type.link');
    case 'image':
      return translate('cmsRest.type.image');
    case 'list':
      return translate('cmsRest.type.list');
    case 'json':
      return translate('cmsRest.type.json');
    default: {
      const exhaustive: never = type;
      return exhaustive;
    }
  }
}

/** The types a field may take, given the kind of values it holds. */
export function restTypeOptions(kind: RestFieldKind, translate: Translator): readonly DropdownOption<RestFieldType>[] {
  return typesForKind(kind).map((type) => ({ value: type, label: restTypeLabel(type, translate) }));
}

export function keyPlacementOptions(translate: Translator): readonly DropdownOption<RestKeyPlacement>[] {
  return REST_KEY_PLACEMENTS.map((placement) => ({ value: placement, label: keyPlacementLabel(placement, translate) }));
}

function keyPlacementLabel(placement: RestKeyPlacement, translate: Translator): string {
  switch (placement) {
    case 'none':
      return translate('cmsRest.step.keySend.none');
    case 'bearer':
      return translate('cmsRest.step.keySend.bearer');
    case 'header':
      return translate('cmsRest.step.keySend.header');
    case 'query':
      return translate('cmsRest.step.keySend.query');
    default: {
      const exhaustive: never = placement;
      return exhaustive;
    }
  }
}

/** A refused key name or value in words; never the text that was typed. */
export function keyProblemText(problem: KeyProblem, translate: Translator): string {
  switch (problem) {
    case 'header-name':
      return translate('cmsRest.key.headerName');
    case 'param-name':
      return translate('cmsRest.key.paramName');
    case 'env-name':
      return translate('cmsRest.key.envName');
    case 'env-public':
      return translate('cmsRest.key.envPublic');
    case 'value-empty':
      return translate('cmsRest.key.valueEmpty');
    case 'value-chars':
      return translate('cmsRest.key.valueChars');
    case 'value-long':
      return translate('cmsRest.key.valueLong');
    default: {
      const exhaustive: never = problem;
      return exhaustive;
    }
  }
}
