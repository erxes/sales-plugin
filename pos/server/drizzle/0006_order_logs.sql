CREATE TABLE `order_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`pos_id` text NOT NULL,
	`source` text NOT NULL,
	`action` text NOT NULL,
	`order_id` text,
	`order_number` text,
	`cover_id` text,
	`cart_id` text,
	`user_id` text NOT NULL,
	`changes` text DEFAULT '[]' NOT NULL,
	`occurred_at` integer NOT NULL,
	FOREIGN KEY (`pos_id`) REFERENCES `poses`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `order_logs_pos_time_idx` ON `order_logs` (`pos_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `order_logs_order_idx` ON `order_logs` (`order_id`);