ALTER TABLE "orchestrationPlan" ADD COLUMN "synthesisHistory" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "collaborationTurn" ADD COLUMN "criterionAssessment" JSONB;
