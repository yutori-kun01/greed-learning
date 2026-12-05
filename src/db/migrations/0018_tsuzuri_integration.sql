CREATE TABLE `tsuzuriMembers` (
	`contactId` text PRIMARY KEY NOT NULL,
	`userId` text,
	`tags` text DEFAULT '[]' NOT NULL,
	`sources` text DEFAULT '[]' NOT NULL,
	`deleted` integer DEFAULT false NOT NULL,
	`redeemedAt` text,
	`updatedAt` text NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `tsuzuriMembers_userId_idx` ON `tsuzuriMembers` (`userId`);--> statement-breakpoint
CREATE TABLE `tsuzuriTagPlans` (
	`id` text PRIMARY KEY NOT NULL,
	`tag` text NOT NULL,
	`planId` text NOT NULL,
	`createdAt` text NOT NULL,
	FOREIGN KEY (`planId`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tsuzuriTagPlans_tag_planId_unique` ON `tsuzuriTagPlans` (`tag`,`planId`);--> statement-breakpoint
ALTER TABLE `siteSettings` ADD `tsuzuriUrl` text;--> statement-breakpoint
ALTER TABLE `siteSettings` ADD `tsuzuriSecretEnc` text;--> statement-breakpoint
ALTER TABLE `siteSettings` ADD `tsuzuriLinkedAt` text;