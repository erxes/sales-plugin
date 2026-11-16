ALTER TABLE "sales_stages" ADD COLUMN "color" text DEFAULT '#64748b' NOT NULL;--> statement-breakpoint
-- Forced RLS hides every row from the migration role; lift it for the backfill only.
ALTER TABLE "sales_stages" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "sales_stages" AS s SET "color" = CASE
  WHEN s."probability" = 'won' THEN '#10b981'
  WHEN s."probability" = 'lost' THEN '#94a3b8'
  ELSE (ARRAY['#3b82f6','#8b5cf6','#f59e0b','#ec4899','#06b6d4','#f97316','#6366f1','#14b8a6'])[(s."order" % 8) + 1]
END;--> statement-breakpoint
ALTER TABLE "sales_stages" FORCE ROW LEVEL SECURITY;
