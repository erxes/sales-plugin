CREATE TABLE `remainders` (
	`pos_id` text NOT NULL,
	`product_id` text NOT NULL,
	`remainder` real NOT NULL,
	`places` text NOT NULL,
	`fetched_at` integer NOT NULL,
	PRIMARY KEY(`pos_id`, `product_id`),
	FOREIGN KEY (`pos_id`) REFERENCES `poses`(`id`) ON UPDATE no action ON DELETE cascade
);
