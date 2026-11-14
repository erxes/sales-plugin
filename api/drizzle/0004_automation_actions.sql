CREATE TABLE "sales_action_runs" (
	"org_id" text NOT NULL,
	"key" text NOT NULL,
	"type" text NOT NULL,
	"output" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "sales_action_runs_pkey" PRIMARY KEY("org_id","key")
);

--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_action_runs');
