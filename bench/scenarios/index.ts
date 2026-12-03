import type { Scenario } from '../lib/context.ts';
import { openCold, openWarm } from './open.ts';
import { placeholder } from './placeholder.ts';
import { scroll1000, scroll1000Inked, scroll1000Night } from './scroll.ts';
import { themeSwitch } from './theme.ts';
import { indexNearby } from './index-nearby.ts';
import { eqPopup } from './eq-popup.ts';
import { scrollSplit2 } from './split.ts';
import { markerJump } from './marker-jump.ts';
import { inkLatency } from './ink.ts';
import { motion } from './motion.ts';
import { scrollFolderSplit } from './folder-split.ts';

/** Every scenario `pnpm bench` runs, in order. Add new ones here and budget them in budgets.json. */
export const scenarios: Scenario[] = [
  placeholder,
  openCold,
  openWarm,
  scroll1000,
  scroll1000Night,
  scroll1000Inked,
  themeSwitch,
  indexNearby,
  eqPopup,
  scrollSplit2,
  markerJump,
  inkLatency,
  motion,
  scrollFolderSplit,
];
