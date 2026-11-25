import { PluginCallError } from '@erxes/plugin-sdk';

/**
 * Other plugins' APIs as core lets sales call them, per organisation and plugin: the address of
 * a fake one, or the code core refuses the call token with. `fakeCore.fetchPlugin` reads it.
 */
const reachable = new Map<string, { url: string } | { refused: string }>();

const keyOf = (orgId: string, plugin: string) => `${orgId}/${plugin}`;

/** The plugin is installed and its reads approved in the organisation: calls go to `url`. */
export const installPlugin = (orgId: string, plugin: string, url: string) => {
  reachable.set(keyOf(orgId, plugin), { url });
};

/** Core refuses the organisation's call token for the plugin with `code` (`READ_NOT_APPROVED`). */
export const refusePlugin = (orgId: string, plugin: string, code: string) => {
  reachable.set(keyOf(orgId, plugin), { refused: code });
};

/**
 * `core.fetchPlugin`: the fake's `<url><path>`, signed `Bearer <orgId>`, as the call token would
 * say which organisation it is. Not installed: PLUGIN_NOT_INSTALLED, as core answers.
 */
export const fetchPlugin = async (
  orgId: string,
  plugin: string,
  path: string,
  init: RequestInit = {},
) => {
  const target = reachable.get(keyOf(orgId, plugin)) ?? { refused: 'PLUGIN_NOT_INSTALLED' };

  if ('refused' in target) throw new PluginCallError(403, target.refused, `${plugin}: refused`);

  const headers = new Headers(init.headers);

  headers.set('authorization', `Bearer ${orgId}`);

  return fetch(`${target.url}${path}`, { ...init, headers });
};
