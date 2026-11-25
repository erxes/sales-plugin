import { permission } from '#/core.ts';
import { readsCore } from '#/orpc.ts';
import { activeGateways, ebarimtConfigsOf } from './payments.service.ts';
import { PaymentOptions } from './schemas.ts';

/** What a POS or pipeline may pick on its payments card: core's active gateways and eBarimt configs. */
const options = readsCore(
  permission('pos.view'),
  permission('pipeline.manage'),
  permission('ebarimt.manage'),
)
  .route({
    summary: "List core's active payment gateways and eBarimt configs a POS or pipeline may pick",
  })
  .output(PaymentOptions)
  .handler(async ({ context: { member } }) => {
    const [gateways, ebarimtConfigs] = await Promise.all([
      activeGateways(member.orgId),
      ebarimtConfigsOf(member.orgId),
    ]);

    return { gateways, ebarimtConfigs };
  });

export const paymentProcedures = { options };
