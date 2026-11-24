CREATE TABLE `invoices` (
	`id` text PRIMARY KEY NOT NULL,
	`pos_id` text NOT NULL,
	`order_id` text NOT NULL,
	`gateway_id` text NOT NULL,
	`amount` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`payment` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`pos_id`) REFERENCES `poses`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `invoices_order_idx` ON `invoices` (`order_id`);--> statement-breakpoint
CREATE TABLE `receipts` (
	`id` text PRIMARY KEY NOT NULL,
	`pos_id` text NOT NULL,
	`order_id` text NOT NULL,
	`kind` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`ebarimt_id` text,
	`return_of_id` text,
	`type` text,
	`register_number` text,
	`customer_tin` text,
	`customer_name` text,
	`consumer_no` text,
	`total_amount` integer DEFAULT 0 NOT NULL,
	`total_vat` integer DEFAULT 0 NOT NULL,
	`total_city_tax` integer DEFAULT 0 NOT NULL,
	`bill_id` text,
	`bill_date` text,
	`lottery` text,
	`qr_data` text,
	`error` text,
	`request` text,
	`response` text,
	`sent_at` integer,
	`inactive_at` integer,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`pos_id`) REFERENCES `poses`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `receipts_order_idx` ON `receipts` (`order_id`,`created_at`);