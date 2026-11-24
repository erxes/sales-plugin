-- A POS client token now names its organisation, so the lookup runs inside it. Tokens issued
-- before this name none and stop working; the POS gets a new one from its settings.
DELETE FROM "sales_pos_tokens";
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_pos_tokens', 'pos_org_id');
