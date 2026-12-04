-- Settings still on the tax office's own lookup move to Erkhet's bridge, which also answers
-- servers outside Mongolia. Forced RLS hides every row from the migration role; lift it for the
-- update only.
ALTER TABLE "sales_ebarimt_settings" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "sales_ebarimt_settings" SET "check_taxpayer_url" = 'https://ebarimt-bridge.erkhet.biz'
WHERE "check_taxpayer_url" = 'https://api.ebarimt.mn/api/info/check';--> statement-breakpoint
ALTER TABLE "sales_ebarimt_settings" FORCE ROW LEVEL SECURITY;
