import { bearerOf, verifyCoreCall, verifyPluginSession } from '@erxes/plugin-sdk';
import { onError, ORPCError } from '@orpc/server';
import { RPCHandler } from '@orpc/server/node';
import cors from 'cors';
import express from 'express';
import { pinoHttp } from 'pino-http';
import { z, ZodError } from 'zod';
import { config, PLUGIN } from '#/config.ts';
import { deliveryRouter } from '#/delivery.ts';
import { logger } from '#/logger.ts';
import { isAction, runAction } from '#/modules/automations/actions.ts';
import { automationRecords, isRecordType } from '#/modules/automations/records.ts';
import { posClientRoutes } from '#/modules/pos/client/routes.ts';
import { router } from '#/router.ts';

const rpc = new RPCHandler(router, {
  interceptors: [
    onError((error) => {
      if (!(error instanceof ORPCError) || error.status >= 500) logger.error(error);
    }),
  ],
});

/** The member behind a request from the plugin UI, or null without a valid session token. */
const memberOf = async (authorization: string | undefined) => {
  const token = bearerOf(authorization);

  if (!token) return null;

  return verifyPluginSession(token, { coreUrl: config.coreUrl, plugin: PLUGIN }).catch(() => null);
};

export const createApp = () => {
  const app = express();

  app.disable('x-powered-by');
  app.use(pinoHttp({ logger }));
  // The plugin UI runs inside web and calls this API from web's origin.
  app.use(cors({ origin: config.coreUiOrigin, maxAge: 600 }));

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  // The POS client app signs in with its POS's token, not a member's session.
  app.use('/pos-client', posClientRoutes());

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

  // erxes-ui's pluginFetch adds a 5-minute session token core issued for this member and plugin.
  app.use('/api/rpc', async (req, res, next) => {
    const member = await memberOf(req.headers.authorization);

    if (!member) {
      res.status(401).json({ message: 'Open this plugin inside erxes to sign in' });

      return;
    }

    const { matched } = await rpc.handle(req, res, { prefix: '/api/rpc', context: { member } });

    if (!matched) next();
  });

  if (config.uiDir) app.use('/ui', express.static(config.uiDir));

  return app;
};
