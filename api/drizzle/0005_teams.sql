CREATE TABLE "sales_team_members" (
	"org_id" text NOT NULL,
	"team_id" text NOT NULL,
	"user_id" text NOT NULL,
	CONSTRAINT "sales_team_members_pkey" PRIMARY KEY("org_id","team_id","user_id")
);--> statement-breakpoint
CREATE TABLE "sales_teams" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"code" text,
	"parent_id" text,
	"supervisor_id" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "sales_deal_lines" ADD COLUMN "branch_id" text;--> statement-breakpoint
ALTER TABLE "sales_deal_lines" ADD COLUMN "department_id" text;--> statement-breakpoint
ALTER TABLE "sales_deals" ADD COLUMN "department_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_deals" ADD COLUMN "branch_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_pipelines" ADD COLUMN "department_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_pipelines" ADD COLUMN "branch_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_pipelines" ADD COLUMN "only_team_deals" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_stages" ADD COLUMN "department_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_pos" ADD COLUMN "branch_id" text;--> statement-breakpoint
ALTER TABLE "sales_pos" ADD COLUMN "department_id" text;--> statement-breakpoint
ALTER TABLE "sales_pos" ADD COLUMN "allow_branch_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_pos_orders" ADD COLUMN "branch_id" text;--> statement-breakpoint
ALTER TABLE "sales_pos_orders" ADD COLUMN "department_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_teams_org_id_key" ON "sales_teams" USING btree ("org_id","id");--> statement-breakpoint
ALTER TABLE "sales_team_members" ADD CONSTRAINT "sales_team_members_team_fk" FOREIGN KEY ("org_id","team_id") REFERENCES "public"."sales_teams"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sales_team_members_org_user_idx" ON "sales_team_members" USING btree ("org_id","user_id");--> statement-breakpoint
CREATE INDEX "sales_teams_org_kind_idx" ON "sales_teams" USING btree ("org_id","kind","parent_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_teams');--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_team_members');
