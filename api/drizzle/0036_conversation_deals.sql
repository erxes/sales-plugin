CREATE TABLE "sales_conversation_deals" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"deal_id" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sales_conversation_deals" ADD CONSTRAINT "sales_conversation_deals_deal_fk" FOREIGN KEY ("org_id","deal_id") REFERENCES "public"."sales_deals"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_conversation_deals_org_conversation_key" ON "sales_conversation_deals" USING btree ("org_id","conversation_id");--> statement-breakpoint
CREATE INDEX "sales_conversation_deals_org_deal_idx" ON "sales_conversation_deals" USING btree ("org_id","deal_id");
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_conversation_deals');
