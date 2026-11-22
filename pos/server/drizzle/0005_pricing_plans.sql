ALTER TABLE `order_items` ADD `plan_discount` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `order_items` ADD `plan_names` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `order_items` ADD `is_bonus` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `pricing_skipped` integer DEFAULT false NOT NULL;