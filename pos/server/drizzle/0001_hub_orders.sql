CREATE TABLE `covers` (
	`id` text PRIMARY KEY NOT NULL,
	`pos_id` text NOT NULL,
	`user_id` text NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`begin_at` integer NOT NULL,
	`end_at` integer NOT NULL,
	`description` text,
	`details` text DEFAULT '[]' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`sync_state` text DEFAULT 'local' NOT NULL,
	`sync_error` text,
	FOREIGN KEY (`pos_id`) REFERENCES `poses`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `covers_pos_end_idx` ON `covers` (`pos_id`,`end_at`);--> statement-breakpoint
CREATE TABLE `order_items` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`product_id` text NOT NULL,
	`name` text NOT NULL,
	`quantity` real NOT NULL,
	`unit_price` integer NOT NULL,
	`discount_percent` real DEFAULT 0 NOT NULL,
	`discount` integer DEFAULT 0 NOT NULL,
	`is_package` integer DEFAULT false NOT NULL,
	`is_take` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`description` text,
	`position` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `order_items_order_idx` ON `order_items` (`order_id`,`position`);--> statement-breakpoint
CREATE TABLE `orders` (
	`id` text PRIMARY KEY NOT NULL,
	`pos_id` text NOT NULL,
	`number` text NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`type` text DEFAULT 'eat' NOT NULL,
	`user_id` text,
	`slot_code` text,
	`description` text,
	`is_pre` integer DEFAULT false NOT NULL,
	`due_at` integer,
	`buyer_type` text,
	`buyer_id` text,
	`buyer_name` text,
	`bill_type` text,
	`register_number` text,
	`company_name` text,
	`total_amount` integer DEFAULT 0 NOT NULL,
	`cash_amount` integer DEFAULT 0 NOT NULL,
	`mobile_amount` integer DEFAULT 0 NOT NULL,
	`paid_amounts` text DEFAULT '[]' NOT NULL,
	`delivery_info` text,
	`return_info` text,
	`coupon_code` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`paid_at` integer,
	`sync_state` text DEFAULT 'local' NOT NULL,
	`sync_error` text,
	`synced_at` integer,
	`sales_id` text,
	FOREIGN KEY (`pos_id`) REFERENCES `poses`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `orders_pos_number_key` ON `orders` (`pos_id`,`number`);--> statement-breakpoint
CREATE INDEX `orders_pos_created_idx` ON `orders` (`pos_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `orders_sync_idx` ON `orders` (`sync_state`);