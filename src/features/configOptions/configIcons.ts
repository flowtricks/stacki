// The Config screen's group heading icons, by the names the catalog uses (shared/properties/configOptions/configGroups.ts):
// all Central outlines (src/ui/central/centralGeometry.tsx, docs/central-icons.md), none drawn here, one distinct
// icon per group and none on rows. A record over every name, so a new one is a compile error here until it has its
// drawing.
import type { ConfigIcon } from '../../../shared/properties/configOptions/configGroups';
import { centralIcon } from '../../ui/central/CentralIcon';
import { box, bubbleText, code, gauge, globe, image, lock, markdown, more, server, sparkle, variables } from '../../ui/central/centralGeometry';
import type { ComponentType } from 'react';
import type { IconProps } from '../../ui/IconBase';

export type ConfigIconComponent = ComponentType<Pick<IconProps, 'size'>>;

export const CONFIG_ICON_COMPONENTS: Readonly<Record<ConfigIcon, ConfigIconComponent>> = {
  globe: centralIcon(globe),
  box: centralIcon(box),
  server: centralIcon(server),
  image: centralIcon(image),
  markdown: centralIcon(markdown),
  bubbleText: centralIcon(bubbleText),
  gauge: centralIcon(gauge),
  lock: centralIcon(lock),
  variables: centralIcon(variables),
  sparkle: centralIcon(sparkle),
  code: centralIcon(code),
  more: centralIcon(more),
};
