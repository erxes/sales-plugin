import type { PluginAssistantSkill } from '@erxes/core-contract';
import type { z } from 'zod';

type Skill = z.input<typeof PluginAssistantSkill>;

export const ASSISTANT_SKILLS = [
  {
    name: 'create-deal',
    description:
      'Create a deal in the right board, pipeline and stage, with its customer and products',
    instructions: `1. \`sales:boards.list\` lists the boards with the pipelines the member sees. Match the member's words to one pipeline; ask when two fit.
2. \`sales:pipelines.get\` gives its stages in order. Use the first stage unless the member names one.
3. Find the customer or company in core first and send its id as \`customerId\` or \`companyId\`. Assignees (\`assignedUserIds\`, team member user ids) are notified, so add them only when the member names them.
4. \`sales:deals.create\` with \`stageId\` and \`name\`. Dates are ISO date-times with the member's UTC offset.
5. For products, \`sales:dealLines.products\` with the new deal's \`dealId\` and \`search\`, then \`sales:dealLines.add\` with \`dealId\` and \`lines\` (\`productId\`, \`quantity\`). Leave \`unitPrice\` out to take the product's price. Money is an integer in the currency's smallest unit.`,
  },
  {
    name: 'move-deal',
    description: 'Find a deal and move it to another stage, or mark it won or lost',
    instructions: `1. \`sales:deals.list\` with \`search\` (name or number), and \`pipelineId\` when the member names one. Ask when several match.
2. \`sales:deals.get\` gives the deal's \`pipelineId\` and stage; \`sales:pipelines.get\` lists that pipeline's stages. A won stage has \`probability: 'won'\`, a lost one \`'lost'\`.
3. A stage set up for eBarimt issues a receipt as a deal enters it, or returns one. Winning a deal also uses its coupon and vouchers and makes its leads customers. Confirm with the member before a move into or out of a won stage.
4. \`sales:deals.move\` with \`id\` and \`stageId\`. A refusal says who may move deals out of or into that stage: tell the member.`,
  },
  {
    name: 'pos-sales-report',
    description:
      'Total POS sales for a period: amounts, payment types, per day, per product or per buyer',
    instructions: `1. Settle the period first. Ask when the member gives none.
2. Send \`paidFrom\` and \`paidTo\` as ISO date-times with the member's UTC offset. Both ends count: October is \`2026-10-01T00:00:00+08:00\` to \`2026-10-31T23:59:59+08:00\`. Add \`posId\` for one till (\`sales:pos.list\`).
3. Pick the report:
   - totals and each payment type: \`sales:posOrders.summary\`
   - per day or hour: \`sales:posOrders.summaryByPeriod\` with \`period\` (\`day\` or \`hour\`, in the server's time zone)
   - per product: \`sales:posOrders.products\`
   - per buyer: \`sales:posOrders.byBuyer\`
4. Amounts come back in the currency's smallest unit: say them in whole currency.`,
  },
  {
    name: 'set-up-pipeline',
    description:
      'Set up a new board and pipeline with its stages, from first contact to won and lost',
    instructions: `1. \`sales:boards.list\` first: add the pipeline to a board that fits rather than a new one. \`sales:boards.create\` with \`name\` only when none fits.
2. Agree on the stages with the member, in order. Each takes \`name\` and \`probability\`: \`'10'\` to \`'90'\` for open stages, \`'won'\` and \`'lost'\` for the ends.
3. \`sales:pipelines.create\` with \`boardId\`, \`name\` and \`stages\` in order.
4. To change it later, \`sales:pipelines.get\`, then \`sales:pipelines.update\` with every stage you keep, each with its \`id\`. A stage left out is deleted, which is refused while it has deals.`,
  },
] satisfies Skill[];
