ALTER TABLE "orchestrationPlan"
ADD COLUMN "pausedAt" TIMESTAMP(3),
ADD COLUMN "synthesis" JSONB;
