CREATE TABLE "sales_loyalty_assignment_awards" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"assignment_id" text NOT NULL,
	"run_id" text NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"status" text NOT NULL,
	"reason" text,
	"entry_id" text,
	"coupon_id" text,
	"tier" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_loyalty_assignment_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"assignment_id" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"cursor" text,
	"awarded" integer DEFAULT 0 NOT NULL,
	"skipped" integer DEFAULT 0 NOT NULL,
	"failed" integer DEFAULT 0 NOT NULL,
	"error" text,
	"started_by" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "sales_loyalty_assignments" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"owner_type" text NOT NULL,
	"audience" text NOT NULL,
	"segment_id" text,
	"owner_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"reward" text NOT NULL,
	"wallet_id" text,
	"points" numeric(18, 4),
	"coupon_campaign_id" text,
	"tier" text,
	"schedule" text DEFAULT 'once' NOT NULL,
	"run_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"last_run_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_loyalty_assignments_audience_check" CHECK (("sales_loyalty_assignments"."audience" = 'segment') = ("sales_loyalty_assignments"."segment_id" is not null)),
	CONSTRAINT "sales_loyalty_assignments_reward_check" CHECK (("sales_loyalty_assignments"."reward" = 'points' and "sales_loyalty_assignments"."wallet_id" is not null and "sales_loyalty_assignments"."points" > 0)
        or ("sales_loyalty_assignments"."reward" = 'coupon' and "sales_loyalty_assignments"."coupon_campaign_id" is not null)
        or ("sales_loyalty_assignments"."reward" = 'tier' and "sales_loyalty_assignments"."wallet_id" is not null and "sales_loyalty_assignments"."tier" is not null))
);
--> statement-breakpoint
CREATE TABLE "sales_deal_stage_changes" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"deal_id" text NOT NULL,
	"from_stage_id" text,
	"stage_id" text NOT NULL,
	"probability" text NOT NULL,
	"moved_by" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sales_loyalty_coupons" ADD COLUMN "owner_type" text;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_coupons" ADD COLUMN "owner_id" text;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_wallets" ADD COLUMN "spend_rules" jsonb DEFAULT '{"minBalance":null,"maxShare":null,"step":null}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_wallets" ADD COLUMN "tier_measure" text;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_wallets" ADD COLUMN "tier_window" text DEFAULT 'lifetime' NOT NULL;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_wallets" ADD COLUMN "tier_window_months" integer;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_wallets" ADD COLUMN "tier_counts_from" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_wallets" ADD COLUMN "tier_only_up" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "sales_stages" ADD COLUMN "exit_rule" text DEFAULT 'anyone' NOT NULL;
--> statement-breakpoint
ALTER TABLE "sales_stages" ADD COLUMN "exit_member_ids" text[] DEFAULT '{}'::text[] NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_assignment_runs_org_id_key" ON "sales_loyalty_assignment_runs" USING btree ("org_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_assignments_org_id_key" ON "sales_loyalty_assignments" USING btree ("org_id","id");
--> statement-breakpoint
ALTER TABLE "sales_loyalty_assignment_awards" ADD CONSTRAINT "sales_loyalty_assignment_awards_assignment_fk" FOREIGN KEY ("org_id","assignment_id") REFERENCES "public"."sales_loyalty_assignments"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_assignment_awards" ADD CONSTRAINT "sales_loyalty_assignment_awards_run_fk" FOREIGN KEY ("org_id","run_id") REFERENCES "public"."sales_loyalty_assignment_runs"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_assignment_runs" ADD CONSTRAINT "sales_loyalty_assignment_runs_assignment_fk" FOREIGN KEY ("org_id","assignment_id") REFERENCES "public"."sales_loyalty_assignments"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_assignments" ADD CONSTRAINT "sales_loyalty_assignments_wallet_fk" FOREIGN KEY ("org_id","wallet_id") REFERENCES "public"."sales_loyalty_wallets"("org_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_assignments" ADD CONSTRAINT "sales_loyalty_assignments_coupon_campaign_fk" FOREIGN KEY ("org_id","coupon_campaign_id") REFERENCES "public"."sales_loyalty_coupon_campaigns"("org_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_deal_stage_changes" ADD CONSTRAINT "sales_deal_stage_changes_deal_fk" FOREIGN KEY ("org_id","deal_id") REFERENCES "public"."sales_deals"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_assignment_awards_org_owner_key" ON "sales_loyalty_assignment_awards" USING btree ("org_id","assignment_id","owner_type","owner_id");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_assignment_awards_org_run_idx" ON "sales_loyalty_assignment_awards" USING btree ("org_id","run_id");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_assignment_awards_org_owner_idx" ON "sales_loyalty_assignment_awards" USING btree ("org_id","owner_type","owner_id");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_assignment_runs_org_assignment_idx" ON "sales_loyalty_assignment_runs" USING btree ("org_id","assignment_id","started_at");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_assignments_org_created_idx" ON "sales_loyalty_assignments" USING btree ("org_id","created_at");
--> statement-breakpoint
CREATE INDEX "sales_deal_stage_changes_org_deal_idx" ON "sales_deal_stage_changes" USING btree ("org_id","deal_id","created_at");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_coupons_org_owner_idx" ON "sales_loyalty_coupons" USING btree ("org_id","owner_type","owner_id") WHERE "sales_loyalty_coupons"."owner_id" is not null;
--> statement-breakpoint
-- Forced RLS hides every row from the migration role; lift it for the data moves only.
ALTER TABLE "sales_deals" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_stages" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_pipelines" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_pos" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_pos_orders" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_wallets" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_score_campaigns" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_entries" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- The stage history starts with the stage each deal stands in.
INSERT INTO "sales_deal_stage_changes" ("id", "org_id", "deal_id", "stage_id", "probability", "created_at")
SELECT gen_random_uuid()::text, d."org_id", d."id", d."stage_id", s."probability", d."stage_changed_at"
FROM "sales_deals" AS d
JOIN "sales_stages" AS s ON s."org_id" = d."org_id" AND s."id" = d."stage_id";
--> statement-breakpoint
-- Spending rules move from score campaigns to their wallet: those of its first campaign that set any.
UPDATE "sales_loyalty_wallets" AS w SET "spend_rules" = c."spend_rules"
FROM (
  SELECT DISTINCT ON ("org_id", "wallet_id") "org_id", "wallet_id", "spend_rules"
  FROM "sales_loyalty_score_campaigns"
  WHERE "spend_rules" ->> 'minBalance' IS NOT NULL
    OR "spend_rules" ->> 'maxShare' IS NOT NULL
    OR "spend_rules" ->> 'step' IS NOT NULL
  ORDER BY "org_id", "wallet_id", "status" = 'active' DESC, "order", "created_at"
) AS c
WHERE c."org_id" = w."org_id" AND c."wallet_id" = w."id";
--> statement-breakpoint
-- A payment by an old point row moves to its campaign's wallet's key, on deals and POS orders.
UPDATE "sales_deals" AS d SET "payments" = (
  SELECT jsonb_object_agg(coalesce('loyalty_' || c."wallet_id", x.key), x.value)
  FROM jsonb_each(d."payments") AS x(key, value)
  JOIN "sales_stages" AS s ON s."org_id" = d."org_id" AND s."id" = d."stage_id"
  JOIN "sales_pipelines" AS p ON p."org_id" = s."org_id" AND p."id" = s."pipeline_id"
  LEFT JOIN LATERAL (
    SELECT e ->> 'scoreCampaignId' AS "campaign_id"
    FROM jsonb_array_elements(p."payment_types") AS e
    WHERE e ->> 'type' = x.key AND e ->> 'scoreCampaignId' IS NOT NULL
    LIMIT 1
  ) AS r ON true
  LEFT JOIN "sales_loyalty_score_campaigns" AS c ON c."org_id" = d."org_id" AND c."id" = r."campaign_id"
)
WHERE d."payments" <> '{}'::jsonb;
--> statement-breakpoint
UPDATE "sales_pos_orders" AS o SET "paid_amounts" = (
  SELECT jsonb_agg(
    CASE WHEN c."wallet_id" IS NULL THEN a.e
      ELSE jsonb_set(a.e, '{type}', to_jsonb('loyalty_' || c."wallet_id")) END
    ORDER BY a.n)
  FROM jsonb_array_elements(o."paid_amounts") WITH ORDINALITY AS a(e, n)
  JOIN "sales_pos" AS p ON p."org_id" = o."org_id" AND p."id" = o."pos_id"
  LEFT JOIN LATERAL (
    SELECT t ->> 'scoreCampaignId' AS "campaign_id"
    FROM jsonb_array_elements(p."payment_types") AS t
    WHERE t ->> 'type' = a.e ->> 'type' AND t ->> 'scoreCampaignId' IS NOT NULL
    LIMIT 1
  ) AS r ON true
  LEFT JOIN "sales_loyalty_score_campaigns" AS c ON c."org_id" = o."org_id" AND c."id" = r."campaign_id"
)
WHERE jsonb_array_length(o."paid_amounts") > 0
  AND EXISTS (
    SELECT 1 FROM "sales_pos" AS p
    WHERE p."org_id" = o."org_id" AND p."id" = o."pos_id"
      AND jsonb_path_exists(p."payment_types", '$[*].scoreCampaignId')
  );
--> statement-breakpoint
-- The rows themselves: a point row names its wallet, keyed loyalty_<walletId>.
UPDATE "sales_pipelines" AS p SET "payment_types" = (
  SELECT coalesce(jsonb_agg(
    CASE WHEN c."wallet_id" IS NULL THEN r.e - 'scoreCampaignId'
      ELSE jsonb_build_object('type', 'loyalty_' || c."wallet_id", 'title', r.e ->> 'title', 'walletId', c."wallet_id") END
    ORDER BY r.n), '[]'::jsonb)
  FROM jsonb_array_elements(p."payment_types") WITH ORDINALITY AS r(e, n)
  LEFT JOIN "sales_loyalty_score_campaigns" AS c ON c."org_id" = p."org_id" AND c."id" = r.e ->> 'scoreCampaignId'
)
WHERE jsonb_path_exists(p."payment_types", '$[*].scoreCampaignId');
--> statement-breakpoint
UPDATE "sales_pos" AS p SET "payment_types" = (
  SELECT coalesce(jsonb_agg(
    CASE WHEN c."wallet_id" IS NULL THEN r.e - 'scoreCampaignId'
      ELSE jsonb_build_object('type', 'loyalty_' || c."wallet_id", 'title', r.e ->> 'title', 'walletId', c."wallet_id") END
    ORDER BY r.n), '[]'::jsonb)
  FROM jsonb_array_elements(p."payment_types") WITH ORDINALITY AS r(e, n)
  LEFT JOIN "sales_loyalty_score_campaigns" AS c ON c."org_id" = p."org_id" AND c."id" = r.e ->> 'scoreCampaignId'
)
WHERE jsonb_path_exists(p."payment_types", '$[*].scoreCampaignId');
--> statement-breakpoint
-- Paying with points stands per wallet now, not per campaign.
UPDATE "sales_loyalty_entries" SET "campaign_id" = NULL
WHERE "action" = 'subtract'
  OR ("action" = 'refund' AND "source_entry_id" IN (
    SELECT "id" FROM "sales_loyalty_entries" WHERE "action" = 'subtract'));
--> statement-breakpoint
ALTER TABLE "sales_deals" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_stages" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_pipelines" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_pos" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_pos_orders" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_wallets" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_score_campaigns" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_entries" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_score_campaigns" DROP COLUMN "spend_rules";
--> statement-breakpoint
ALTER TABLE "sales_loyalty_coupons" ADD CONSTRAINT "sales_loyalty_coupons_owner_check" CHECK (("sales_loyalty_coupons"."owner_type" is null) = ("sales_loyalty_coupons"."owner_id" is null));
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_deal_stage_changes');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_assignments');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_assignment_runs');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_assignment_awards');
