-- Place and split rules pick products by core's tags and product views too: the rules saved
-- before name none.
-- Forced RLS hides every row from the migration role; lift it for the backfill only.
ALTER TABLE "sales_stage_places" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "sales_stage_places" SET
  "split" = CASE
    WHEN jsonb_typeof("split") = 'object' THEN '{"tagIds": [], "excludeTagIds": [], "viewIds": []}'::jsonb || "split"
    ELSE "split"
  END,
  "places" = COALESCE((
    SELECT jsonb_agg('{"tagIds": [], "excludeTagIds": [], "viewIds": []}'::jsonb || r.rule ORDER BY r.position)
    FROM jsonb_array_elements("places") WITH ORDINALITY AS r(rule, position)
  ), '[]'::jsonb);--> statement-breakpoint
ALTER TABLE "sales_stage_places" FORCE ROW LEVEL SECURITY;
