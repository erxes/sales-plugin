CREATE TABLE "sales_pos_passwords" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"user_id" text NOT NULL,
	"password_hash" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_pos_passwords_org_user_key" ON "sales_pos_passwords" USING btree ("org_id","user_id");
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_pos_passwords');
