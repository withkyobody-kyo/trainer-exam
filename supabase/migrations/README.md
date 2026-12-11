# Trainer exam migrations

Apply the existing `supabase/001` through `007` schema and catalog scripts first, then these migrations in filename order.

- `20261211110537_admin_question_reviews.sql`: private administrator review records and permission-checked review RPCs.
- `20261211111751_admin_question_publications.sql`: private question drafts, immutable published revisions, public question projection, and version-pinned session grading.

Migration filenames were generated with the official Supabase CLI. The administrator interface uses public browser credentials; administrator privileges are checked on the server for every private operation. Never put service-role credentials in client code.

The database regression scripts under `tests` run inside transactions and end with rollback. See `ADMIN-REVIEW.md` for the operator workflow and record-preservation behavior.
