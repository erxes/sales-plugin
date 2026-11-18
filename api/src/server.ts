import { bearerOf, verifyCoreCall, verifyPluginCall, verifyPluginSession } from '@erxes/plugin-sdk';
import { pluginOpenApi } from '@erxes/plugin-sdk/openapi';
import { OpenAPIHandler } from '@orpc/openapi/node';
import { onError, ORPCError } from '@orpc/server';
import { RPCHandler } from '@orpc/server/node';
import cors from 'cors';
import express from 'express';
import { pinoHttp } from 'pino-http';
import { z, ZodError } from 'zod';
import { config, PLUGIN } from '#/config.ts';
import { manifest } from '#/core.ts';
import { deliveryRouter } from '#/delivery.ts';
import { logger } from '#/logger.ts';
import { isAction, runAction } from '#/modules/automations/actions.ts';
import { automationRecords, isRecordType } from '#/modules/automations/records.ts';
import { posClientRoutes } from '#/modules/pos/client/routes.ts';
import { router } from '#/router.ts';

const logFailure = (error: unknown) => {
  if (!(error instanceof ORPCError) || error.status >= 500) logger.error(error);
};

// The same procedures twice: RPC for the plugin UI, REST (documented below) for scripts.
const rpc = new RPCHandler(router, { interceptors: [onError(logFailure)] });
const rest = new OpenAPIHandler(router, { interceptors: [onError(logFailure)] });

/** Settings › Developer › API reference in core shows it (the manifest's `api.docs`). */
const memberDoc = pluginOpenApi(router, {
  plugin: PLUGIN,
  audience: 'member',
  title: manifest.title,
  version: manifest.version,
  description: manifest.description,
  server: `${config.publicUrl}/api`,
  prefix: '/v1',
});

const anyOrigin = cors({ origin: true, credentials: false, maxAge: 600 });

/**
 * Who is calling: the member behind a request from the plugin UI (a session token), or another
 * plugin reading for an organisation (a plugin call token from `core.fetchPlugin`, `userId`
 * `plugin:<name>`, with the reads the owner approved). Null without a valid token of either kind.
 */
const memberOf = async (authorization: string | undefined) => {
  const token = bearerOf(authorization);

  if (!token) return null;

  const options = { coreUrl: config.coreUrl, plugin: PLUGIN };

  return verifyPluginSession(token, options)
    .catch(() => verifyPluginCall(token, options))
    .catch(() => null);
};

/** The API; requests log to `log` (tests pass their own). */
export const createApp = (log = logger) => {
  const app = express();

  app.disable('x-powered-by');
  app.use(pinoHttp({ logger: log }));
  // Core's API reference fetches the documents from web at the organisation's own address.
  // They hold no secrets, so any origin may read them.
  app.get('/api/openapi/member.json', anyOrigin, async (_req, res) => {
    res.json(await memberDoc);
  });
  // The plugin UI calls this API from web, at whatever address the organisation
  // uses (acme.os.erxes.io, its own domain). Any origin may: access is the
  // Bearer session token core issues, never a cookie, so CORS guards nothing here.
  // Routes for websites (an API key, customer tokens) set their own CORS.
  app.use(['/api/rpc', '/api/v1', '/ui', '/api/automations/records'], anyOrigin);

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  // The POS client app signs in with its POS's token, not a member's session.
  app.use('/pos-client', cors({ origin: config.coreUiOrigin, maxAge: 600 }), posClientRoutes());

  // Core delivers the plugin's jobs and the events it subscribes to, signed with its keys.
  app.use('/api', deliveryRouter());

  // Core runs automation actions as the plugin, with its own token.
  app.post('/api/automations/actions/:type', express.json({ limit: '1mb' }), async (req, res) => {
    const type = req.params.type;
    const key = req.get('idempotency-key');

    const caller = await verifyCoreCall(bearerOf(req.headers.authorization) ?? '', {
      coreUrl: config.coreUrl,
      plugin: PLUGIN,
    }).catch(() => null);

    if (!caller) {
      res.status(401).json({ message: 'Only core runs automation actions' });

      return;
    }

    if (!isAction(type) || !key) {
      res
        .status(400)
        .json({ message: isAction(type) ? 'Idempotency-Key is missing' : `No action ${type}` });

      return;
    }

    try {
      res.json(await runAction(caller, type, key, req.body));
    } catch (error) {
      const message =
        error instanceof ZodError
          ? z.prettifyError(error)
          : error instanceof ORPCError
            ? error.message
            : null;

      if (!message) logger.error({ err: error, type }, 'automation action failed');
      res.status(message ? 400 : 500).json({ message: message ?? 'The action failed' });
    }
  });

  // The choices of an action's pipeline and stage inputs, for the member building an automation.
  app.get('/api/automations/records/:recordType', async (req, res) => {
    const member = await memberOf(req.headers.authorization);
    const { recordType } = req.params;

    if (!member) {
      res.status(401).json({ message: 'Open this plugin inside erxes to sign in' });

      return;
    }

    if (!isRecordType(recordType)) {
      res.status(404).json({ message: `No records of type ${recordType}` });

      return;
    }

    const parent = typeof req.query.parent === 'string' ? req.query.parent : '';

    res.json(await automationRecords(member, recordType, parent));
  });

  // A 5-minute session token core issued for this member and plugin: erxes-ui's pluginFetch
  // adds it, and a script gets one from core with an API key.
  for (const [prefix, handler] of [
    ['/api/rpc', rpc],
    ['/api/v1', rest],
  ] as const) {
    app.use(prefix, async (req, res, next) => {
      const member = await memberOf(req.headers.authorization);

      if (!member) {
        res.status(401).json({ message: 'Send a session token for this plugin from core' });

        return;
      }

      const { matched } = await handler.handle(req, res, { prefix, context: { member } });

      if (!matched) next();
    });
  }

  if (config.uiDir) app.use('/ui', express.static(config.uiDir));

  return app;
};
