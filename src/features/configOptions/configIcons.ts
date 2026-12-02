// The Config screen's icons, by the names the catalog uses (shared/properties/configOptions/configGroups.ts): all
// Central outlines (src/ui/central/centralGeometry.tsx, docs/central-icons.md), none drawn here. A record over
// every name, so a new one is a compile error here until it has its drawing.
import type { ConfigIcon } from '../../../shared/properties/configOptions/configGroups';
import { centralIcon } from '../../ui/central/CentralIcon';
import {
  arrowRight,
  box,
  bubbleText,
  clock,
  code,
  devices,
  eye,
  folder,
  gauge,
  globe,
  image,
  layers,
  link,
  lock,
  markdown,
  more,
  plug,
  scale,
  server,
  shieldSearch,
  sparkle,
  terminal,
  textSize,
  variables,
} from '../../ui/central/centralGeometry';
import type { ComponentType } from 'react';
import type { IconProps } from '../../ui/IconBase';

export type ConfigIconComponent = ComponentType<Pick<IconProps, 'size'>>;

export const CONFIG_ICON_COMPONENTS: Readonly<Record<ConfigIcon, ConfigIconComponent>> = {
  globe: centralIcon(globe),
  folder: centralIcon(folder),
  link: centralIcon(link),
  box: centralIcon(box),
  server: centralIcon(server),
  lock: centralIcon(lock),
  image: centralIcon(image),
  markdown: centralIcon(markdown),
  bubbleText: centralIcon(bubbleText),
  gauge: centralIcon(gauge),
  variables: centralIcon(variables),
  sparkle: centralIcon(sparkle),
  code: centralIcon(code),
  more: centralIcon(more),
  layers: centralIcon(layers),
  arrowRight: centralIcon(arrowRight),
  plug: centralIcon(plug),
  eye: centralIcon(eye),
  terminal: centralIcon(terminal),
  devices: centralIcon(devices),
  textSize: centralIcon(textSize),
  shieldSearch: centralIcon(shieldSearch),
  scale: centralIcon(scale),
  clock: centralIcon(clock),
};
