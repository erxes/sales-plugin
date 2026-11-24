CREATE TABLE "sales_pos_cover_reopenings" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"pos_id" text NOT NULL,
	"client_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sales_pos_cover_reopenings" ADD CONSTRAINT "sales_pos_cover_reopenings_pos_fk" FOREIGN KEY ("org_id","pos_id") REFERENCES "public"."sales_pos"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_pos_cover_reopenings_org_client_key" ON "sales_pos_cover_reopenings" USING btree ("org_id","pos_id","client_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_pos_cover_reopenings');
--> statement-breakpoint
-- A cash-up's parts now read as the POS hub keeps them: what the orders say and what the cashier
-- counted sit beside the notes, with no `paidDetail`, and a terminal result's bank is its part's
-- payment type. Forced RLS hides every row from the migration role; lift it for the backfill only.
ALTER TABLE "sales_pos_covers" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "sales_pos_covers" AS c SET "details" = COALESCE((
  SELECT jsonb_agg(
    (e.part - 'paidDetail') || jsonb_build_object(
      'expected', COALESCE(
        NULLIF(e.part->'expected', 'null'::jsonb),
        NULLIF(e.part#>'{paidDetail,expected}', 'null'::jsonb),
        '0'::jsonb
      ),
      'counted', COALESCE(
        NULLIF(e.part->'counted', 'null'::jsonb),
        NULLIF(e.part#>'{paidDetail,counted}', 'null'::jsonb),
        (
          SELECT to_jsonb(COALESCE(ROUND(SUM((s.note->>'amount')::numeric)), 0))
          FROM jsonb_array_elements(COALESCE(e.part->'paidSummary', '[]'::jsonb)) AS s(note)
        )
      ),
      'paidSummary', COALESCE(e.part->'paidSummary', '[]'::jsonb),
      'terminalResults', (
        SELECT COALESCE(jsonb_agg(t.result - 'bank'), '[]'::jsonb)
        FROM jsonb_array_elements(COALESCE(e.part->'terminalResults', '[]'::jsonb)) AS t(result)
      )
    )
    ORDER BY e.position
  )
  FROM jsonb_array_elements(c."details") WITH ORDINALITY AS e(part, position)
), '[]'::jsonb);--> statement-breakpoint
ALTER TABLE "sales_pos_covers" FORCE ROW LEVEL SECURITY;
