-- Payment methods and source for online (Paystack) payments. Additive.
-- PostgreSQL cannot use a new enum value in the transaction that adds it,
-- so 0006 (which uses 'provider') is committed separately: scripts/migrate.ts
-- applies each pending migration in its own transaction.
ALTER TYPE "public"."payment_method" ADD VALUE 'mobile_money';--> statement-breakpoint
ALTER TYPE "public"."payment_method" ADD VALUE 'other';--> statement-breakpoint
ALTER TYPE "public"."payment_source" ADD VALUE 'provider';
