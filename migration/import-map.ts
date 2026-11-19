// Where each old collection goes, for scripts/import-mongo.ts (the officenext import). `name` is
// `<database>.<collection>`, a nested list after it (`erxes.deals.productsData`), or one config
// (`erxes.configs.ERKHET`). `into` is the tables it fills; `reason` says why one is left out.
// Shared collections (`boards`, `tags`, `conformities`, `checklists`) hold other plugins' rows
// too: the report counts only the sales ones and says where the rest belong.
export interface Source {
  name: string;
  into?: string;
  reason?: string;
}

const into = (table: string, ...names: string[]) => names.map((name) => ({ name, into: table }));

const leftOut = (reason: string, ...names: string[]) => names.map((name) => ({ name, reason }));

export const SOURCES: Source[] = [
  // The boards for purchases, growth hacks and orphans, and the stage deals with none go to.
  ...into('sales_boards, sales_pipelines, sales_stages', 'importer'),
  ...into('sales_teams', 'erxes.branches', 'erxes.departments'),
  ...into('sales_team_members', 'erxes.users'),
  ...into(
    'sales_boards',
    'erxes.sales_boards',
    'erxes.boards',
    'erxes.purchases_boards',
    'erxes_office.boards',
  ),
  ...into(
    'sales_pipelines',
    'erxes.sales_pipelines',
    'erxes.pipelines',
    'erxes.purchases_pipelines',
    'erxes_office.pipelines',
  ),
  ...into(
    'sales_stages',
    'erxes.sales_stages',
    'erxes.stages',
    'erxes.purchases_stages',
    'erxes_office.stages',
  ),
  ...into(
    'sales_labels',
    'erxes.sales_pipeline_labels',
    'erxes.pipeline_labels',
    'erxes.purchases_pipeline_labels',
    'erxes.growthhacks_pipeline_labels',
    'erxes_office.pipeline_labels',
    'erxes.tags',
  ),
  ...into(
    'sales_deals',
    'erxes.deals',
    'erxes.purchases',
    'erxes.growth_hacks',
    'erxes_office.deals',
    'erxes_office.growth_hacks',
  ),
  ...into(
    'sales_deal_lines',
    'erxes.deals.productsData',
    'erxes.purchases.productsData',
    'erxes.growth_hacks.productsData',
    'erxes_office.deals.productsData',
    'erxes_office.growth_hacks.productsData',
  ),
  ...into(
    'sales_deals (customer_id, company_id, relations)',
    'erxes.conformities',
    'erxes_office.conformities',
  ),
  ...into(
    'sales_checklists',
    'erxes.sales_checklists',
    'erxes.checklists',
    'erxes.purchases_checklists',
    'erxes_office.checklists',
  ),
  ...into(
    'sales_checklist_items',
    'erxes.sales_checklist_items',
    'erxes.deal_checklist_items',
    'erxes.checklist_items',
    'erxes.purchases_checklist_items',
    'erxes.growthhack_checklist_items',
    'erxes_office.checklist_items',
  ),
  ...into('sales_pos', 'erxes.pos'),
  ...into('sales_erkhet_pos_configs', 'erxes.pos.erkhetConfig'),
  ...into('sales_pos_slots', 'erxes.pos_slots', 'erxes.posclient_slots'),
  ...into('sales_product_groups', 'erxes.product_groups'),
  ...into('sales_pos_orders', 'erxes.pos_orders', 'erxes.posclient_orders'),
  ...into('sales_pos_order_lines', 'erxes.pos_orders.items', 'erxes.posclient_order_items'),
  ...into('sales_pos_covers', 'erxes.pos_covers', 'erxes.posclient_covers'),
  ...into('sales_ebarimt_product_rules', 'erxes.ebarimt_product_rules'),
  ...into('sales_ebarimt_product_groups', 'erxes.ebarimt_product_groups'),
  ...into(
    'sales_ebarimt_stage_configs',
    'erxes.configs.stageInEbarimt',
    'erxes.configs.returnStageInEbarimt',
  ),
  ...into('sales_erkhet_settings', 'erxes.configs.ERKHET'),
  ...into(
    'sales_erkhet_stage_configs',
    'erxes.configs.ebarimtConfig',
    'erxes.configs.stageInMoveConfig',
    'erxes.configs.returnEbarimtConfig',
  ),
  ...into('sales_erkhet_sync_logs', 'erxes.syncerkhet_synclogs'),
  ...leftOut(
    'PosAPI 2 settings (an eBarimt proxy URL) with no merchant TIN or district code, which PosAPI 3 needs: members set eBarimt up again',
    'erxes.configs.EBARIMT',
  ),
  ...leftOut(
    'deals take the organisation’s currency, and lines their unit from the old line or core’s product',
    'erxes.configs.dealCurrency',
    'erxes.configs.dealUOM',
  ),
  ...leftOut(
    'remainders by pipeline are not ported (MIGRATION.md, erkhet)',
    'erxes.configs.remainderConfig',
  ),
  ...leftOut('the POS client’s copy of `pos`', 'erxes.posclient_configs'),
  ...leftOut(
    'the POS client’s cache of core’s catalog and members; core keeps them',
    'erxes.posclient_products',
    'erxes.posclient_product_categories',
    'erxes.posclient_products_configs',
    'erxes.posclient_users',
  ),
  ...leftOut(
    'no place: the POS order change history is not kept',
    'erxes.posclient_order_change_logs',
  ),
  ...leftOut(
    'the POS client’s eBarimt responses, before the office sent them; empty',
    'erxes.posclient_putresponses',
    'erxes.posclient_put_responses',
  ),
  ...leftOut(
    'no place: deal expenses are not ported',
    'erxes.sales_expenses',
    'erxes.purchases_expenses',
  ),
  ...leftOut(
    'no place: pipeline templates are not ported',
    'erxes.sales_pipeline_templates',
    'erxes.purchases_pipeline_templates',
    'erxes.pipeline_templates',
    'erxes_office.pipeline_templates',
  ),
  ...leftOut(
    'loyalty is out of this plugin’s scope',
    'erxes.sales_loyalty_rules',
    'erxes.sales_loyalty_tier_rules',
  ),
  ...leftOut(
    'the v1 copy’s units and members: sales copies core’s, which come from the main database',
    'erxes_office.branches',
    'erxes_office.departments',
    'erxes_office.users',
  ),
];
