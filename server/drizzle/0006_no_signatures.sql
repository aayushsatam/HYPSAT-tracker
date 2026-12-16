-- Projects no longer wait for signatures: anything still waiting simply starts.
UPDATE "projects"
SET "status" = 'active', "pending_signer_ids" = '{}', "activated_at" = now(), "updated_at" = now()
WHERE "status" = 'pending_signatures';
