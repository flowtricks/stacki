// The Config screen's group heading icons, by the names the catalog uses (shared/properties/configOptions/configGroups.ts):
// all Central outlines (src/ui/central/centralGeometry.tsx, docs/central-icons.md), none drawn here, one distinct
// icon per group and none on rows. A record over every name, so a new one is a compile error here until it has its
// drawing.
import type { ConfigIcon } from '../../../shared/properties/configOptions/configGroups';
import { centralIcon } from '../../ui/central/CentralIcon';
import { box, bubbleText, cloud, code, folder, gauge, globe, image, lock, markdown, more, server, sparkle } from '../../ui/central/centralGeometry';
import type { ComponentType } from 'react';
import type { IconProps } from '../../ui/IconBase';

export type ConfigIconComponent = ComponentType<Pick<IconProps, 'size'>>;

export const CONFIG_ICON_COMPONENTS: Readonly<Record<ConfigIcon, ConfigIconComponent>> = {
  globe: centralIcon(globe),
  bubbleText: centralIcon(bubbleText),
  cloud: centralIcon(cloud),
  folder: centralIcon(folder),
  box: centralIcon(box),
  server: centralIcon(server),
  image: centralIcon(image),
  markdown: centralIcon(markdown),
  gauge: centralIcon(gauge),
  lock: centralIcon(lock),
  sparkle: centralIcon(sparkle),
  code: centralIcon(code),
  more: centralIcon(more),
};
