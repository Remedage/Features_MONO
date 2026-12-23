"""Create hospital-scoped PtManage records and patient document instances."""

from alembic import op

revision = "20261222_0001"
down_revision = None
branch_labels = None
depends_on = None


def _execute_script(script: str) -> None:
    for statement in script.split(";"):
        if statement.strip():
            op.execute(statement)


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto")
    _execute_script(
        """
        CREATE TABLE patients (
            id TEXT PRIMARY KEY,
            hospital_id UUID NOT NULL,
            first_name TEXT NOT NULL,
            last_name TEXT NOT NULL,
            date_of_birth DATE,
            phone TEXT,
            email TEXT,
            address TEXT,
            emergency_contact TEXT,
            reason_for_visit TEXT,
            medical_history TEXT,
            allergies TEXT,
            workflow_stage TEXT NOT NULL DEFAULT 'reception'
                CHECK (workflow_stage IN ('reception', 'assessment', 'treatment', 'follow_up', 'completed')),
            reception_notes TEXT,
            assessment_notes TEXT,
            treatment_plan TEXT,
            follow_up_notes TEXT,
            completion_notes TEXT,
            created_at TIMESTAMPTZ NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL
        );
        CREATE INDEX idx_patients_hospital_name ON patients (hospital_id, LOWER(last_name), LOWER(first_name));
        CREATE INDEX idx_patients_hospital_phone ON patients (hospital_id, phone);

        CREATE TABLE treatments (
            id TEXT PRIMARY KEY,
            hospital_id UUID NOT NULL,
            patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
            treatment_date DATE NOT NULL,
            diagnosis TEXT NOT NULL,
            procedures TEXT,
            treatment_plan TEXT,
            medications TEXT,
            response TEXT,
            notes TEXT,
            created_at TIMESTAMPTZ NOT NULL
        );
        CREATE INDEX idx_treatments_hospital_patient_date
            ON treatments (hospital_id, patient_id, treatment_date DESC, created_at DESC);

        CREATE TABLE patient_documents (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            hospital_id UUID NOT NULL,
            patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
            meddocs_flow_id UUID NOT NULL,
            meddocs_flow_version INTEGER NOT NULL CHECK (meddocs_flow_version >= 1),
            content_snapshot JSONB NOT NULL,
            status TEXT NOT NULL CHECK (status IN ('draft', 'final', 'archived')),
            version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
            created_by_user_id UUID NOT NULL,
            updated_by_user_id UUID NOT NULL,
            supersedes_id UUID REFERENCES patient_documents(id) ON DELETE RESTRICT,
            archived_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX patient_documents_hospital_patient_recent
            ON patient_documents (hospital_id, patient_id, updated_at DESC);
        CREATE INDEX patient_documents_hospital_status_recent
            ON patient_documents (hospital_id, status, updated_at DESC);

        ALTER TABLE patients ENABLE ROW LEVEL SECURITY;
        ALTER TABLE patients FORCE ROW LEVEL SECURITY;
        CREATE POLICY patients_hospital_scope ON patients
            USING (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid)
            WITH CHECK (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid);
        ALTER TABLE treatments ENABLE ROW LEVEL SECURITY;
        ALTER TABLE treatments FORCE ROW LEVEL SECURITY;
        CREATE POLICY treatments_hospital_scope ON treatments
            USING (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid)
            WITH CHECK (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid);
        ALTER TABLE patient_documents ENABLE ROW LEVEL SECURITY;
        ALTER TABLE patient_documents FORCE ROW LEVEL SECURITY;
        CREATE POLICY patient_documents_hospital_scope ON patient_documents
            USING (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid)
            WITH CHECK (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid);
        """
    )


def downgrade() -> None:
    _execute_script(
        """
        DROP TABLE patient_documents;
        DROP TABLE treatments;
        DROP TABLE patients;
        """
    )
