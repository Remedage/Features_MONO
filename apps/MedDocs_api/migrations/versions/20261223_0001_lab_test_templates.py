"""Tag customized templates with a purpose so lab-test drafts can be listed separately."""

from alembic import op

revision = "20261223_0001"
down_revision = "20261222_0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE customized_templates ADD COLUMN kind VARCHAR(20) NOT NULL DEFAULT 'general'")
    op.execute("ALTER TABLE customized_templates ADD CONSTRAINT customized_templates_kind_check CHECK (kind IN ('general', 'lab_test'))")
    op.execute("CREATE INDEX custom_templates_by_hospital_kind ON customized_templates (hospital_id, kind, updated_at DESC)")


def downgrade() -> None:
    op.execute("DROP INDEX custom_templates_by_hospital_kind")
    op.execute("ALTER TABLE customized_templates DROP CONSTRAINT customized_templates_kind_check")
    op.execute("ALTER TABLE customized_templates DROP COLUMN kind")
