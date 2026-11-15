import { addPluginStyles } from 'erxes-ui';
import { PLUGIN } from './orpc.ts';
import css from './styles.css?inline';

let added = false;

/** The plugin's own Tailwind utilities, for its pages and the sections it adds to core's panel. */
export const addSalesStyles = () => {
  if (added) return;

  added = true;
  addPluginStyles(PLUGIN, css);
};
