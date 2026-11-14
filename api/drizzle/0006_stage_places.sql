CREATE TABLE "sales_stage_places" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"stage_id" text NOT NULL,
	"package_field" text,
	"split" jsonb,
	"places" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"print" jsonb,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sales_stage_places" ADD CONSTRAINT "sales_stage_places_stage_fk" FOREIGN KEY ("org_id","stage_id") REFERENCES "public"."sales_stages"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_stage_places_org_stage_key" ON "sales_stage_places" USING btree ("org_id","stage_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_stage_places');