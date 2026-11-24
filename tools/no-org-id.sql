-- The plugin's tables without org_id, each with the reason; tools/check-rls.sql
-- reads them. A tenant_key names the column the table's tenant policy keys on
-- (core_enable_tenant_rls's second argument).
insert into no_org_id (table_name, tenant_key, reason) values
  ('sales_pos_tokens', 'pos_org_id',
   'Maps a POS client token''s hash to its POS; the organisation is the one the token names.');
