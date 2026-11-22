ALTER TABLE `orders` ADD `direct_discount` real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `direct_is_amount` integer DEFAULT false NOT NULL;