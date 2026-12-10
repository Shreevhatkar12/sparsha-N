-- Forms Hub: animator matching, Kobo push state, delete-request approval
ALTER TABLE "form_submissions" ADD COLUMN "external_ref" TEXT;
ALTER TABLE "form_submissions" ADD COLUMN "animator_name" TEXT;
ALTER TABLE "form_submissions" ADD COLUMN "animator_user_id" UUID;
ALTER TABLE "form_submissions" ADD COLUMN "kobo_sync_status" TEXT;
ALTER TABLE "form_submissions" ADD COLUMN "kobo_sync_error" TEXT;
ALTER TABLE "form_submissions" ADD COLUMN "delete_requested_by" UUID;
ALTER TABLE "form_submissions" ADD COLUMN "delete_requested_at" TIMESTAMPTZ(6);
CREATE INDEX "form_submissions_template_id_animator_user_id_idx" ON "form_submissions"("template_id", "animator_user_id");
