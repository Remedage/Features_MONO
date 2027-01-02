"""Create hospital-scoped lab report documents composed from MedDocs templates."""

from alembic import op

revision = "20270101_0002"
down_revision = "20270101_0001"
branch_labels = None
depends_on = None


def _execute_script(script: str) -> None:
    for statement in script.split(";"):
        if statement.strip():
            op.execute(statement)


def upgrade() -> None:
    _execute_script(
        """
        CREATE TABLE lab_documents (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            hospital_id UUID NOT NULL,
            order_id UUID NOT NULL REFERENCES lab_orders(id) ON DELETE CASCADE,
            patient_id UUID NOT NULL REFERENCES lab_patients(id),
            template_source TEXT NOT NULL CHECK (template_source IN ('system', 'custom')),
            template_id TEXT NOT NULL,
            template_slug TEXT,
            template_title TEXT NOT NULL,
            template_version INTEGER,
            title TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'final')),
            content JSONB NOT NULL,
            created_by_user_id UUID NOT NULL,
            created_by_name TEXT,
            finalized_at TIMESTAMPTZ,
            finalized_by_user_id UUID,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX lab_documents_hospital_order
            ON lab_documents (hospital_id, order_id, created_at DESC);
        CREATE INDEX lab_documents_hospital_recent
            ON lab_documents (hospital_id, created_at DESC);

        ALTER TABLE lab_documents ENABLE ROW LEVEL SECURITY;
        ALTER TABLE lab_documents FORCE ROW LEVEL SECURITY;
        CREATE POLICY lab_documents_hospital_scope ON lab_documents
            USING (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid)
            WITH CHECK (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid);
        """
    )


def downgrade() -> None:
    _execute_script(
        """
        DROP TABLE lab_documents;
        """
    )
