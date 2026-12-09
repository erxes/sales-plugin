import { clientAs, pipelineWith } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { addEbarimtConfig } from '#/test/fake-ebarimt.ts';

/**
 * eBarimt on with the stand-in PosAPI, a pipeline whose Paid stage issues receipts and Returned
 * stage returns them, and a phone to sell (₮1,100 with VAT).
 */
export const receiptPipeline = async (
  orgId: string,
  posApi: { url: string; checkTaxpayerUrl: string },
) => {
  const client = clientAs(orgId);
  const { pipeline, stages } = await pipelineWith(client, ['New', 'Paid', 'Returned']);
  const [open, paid, returned] = stages.map((stage) => stage.id);

  addEbarimtConfig(orgId, { posApiUrl: posApi.url });
  await client.ebarimt.saveSettings({ checkTaxpayerUrl: posApi.checkTaxpayerUrl });
  await client.ebarimt.saveStageConfig({ stageId: paid ?? '', kind: 'put', title: 'Paid' });
  await client.ebarimt.saveStageConfig({
    stageId: returned ?? '',
    kind: 'return',
    title: 'Returned',
  });

  const phone = await addProduct(orgId, { name: 'Phone', price: 110_000, code: 'P1' });

  return {
    client,
    pipeline,
    stages,
    open: open ?? '',
    paid: paid ?? '',
    returned: returned ?? '',
    phone,
  };
};
