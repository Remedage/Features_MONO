"""Create hospital-scoped lab patients, test catalog, orders, and order items."""

from alembic import op

revision = "20270101_0001"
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
        CREATE TABLE lab_patients (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            hospital_id UUID NOT NULL,
            display_name TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX lab_patients_hospital_name
            ON lab_patients (hospital_id, LOWER(display_name));

        CREATE TABLE lab_patient_identifiers (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            hospital_id UUID NOT NULL,
            patient_id UUID NOT NULL REFERENCES lab_patients(id) ON DELETE CASCADE,
            source_id TEXT NOT NULL,
            external_id TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            UNIQUE (hospital_id, source_id, external_id)
        );
        CREATE INDEX lab_patient_identifiers_patient
            ON lab_patient_identifiers (hospital_id, patient_id);

        CREATE TABLE lab_tests (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            hospital_id UUID NOT NULL,
            code TEXT NOT NULL,
            name TEXT NOT NULL,
            category TEXT,
            unit TEXT,
            reference_low NUMERIC(14, 4),
            reference_high NUMERIC(14, 4),
            notes TEXT,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            UNIQUE (hospital_id, code)
        );
        CREATE INDEX lab_tests_hospital_name
            ON lab_tests (hospital_id, is_active, LOWER(name));

        CREATE TABLE lab_orders (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            hospital_id UUID NOT NULL,
            patient_id UUID NOT NULL REFERENCES lab_patients(id),
            status TEXT NOT NULL DEFAULT 'ordered'
                CHECK (status IN ('ordered', 'collected', 'resulted', 'cancelled')),
            priority TEXT NOT NULL DEFAULT 'routine'
                CHECK (priority IN ('routine', 'urgent', 'stat')),
            clinical_notes TEXT,
            ordered_by_user_id UUID NOT NULL,
            ordered_by_name TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX lab_orders_hospital_status
            ON lab_orders (hospital_id, status, created_at DESC);
        CREATE INDEX lab_orders_hospital_patient
            ON lab_orders (hospital_id, patient_id, created_at DESC);

        CREATE TABLE lab_order_items (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            hospital_id UUID NOT NULL,
            order_id UUID NOT NULL REFERENCES lab_orders(id) ON DELETE CASCADE,
            test_id UUID NOT NULL REFERENCES lab_tests(id),
            result_value TEXT,
            is_abnormal BOOLEAN,
            status TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'resulted')),
            note TEXT,
            resulted_at TIMESTAMPTZ,
            resulted_by_user_id UUID,
            resulted_by_name TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            UNIQUE (order_id, test_id)
        );
        CREATE INDEX lab_order_items_order
            ON lab_order_items (hospital_id, order_id);

        ALTER TABLE lab_patients ENABLE ROW LEVEL SECURITY;
        ALTER TABLE lab_patients FORCE ROW LEVEL SECURITY;
        CREATE POLICY lab_patients_hospital_scope ON lab_patients
            USING (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid)
            WITH CHECK (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid);
        ALTER TABLE lab_patient_identifiers ENABLE ROW LEVEL SECURITY;
        ALTER TABLE lab_patient_identifiers FORCE ROW LEVEL SECURITY;
        CREATE POLICY lab_patient_identifiers_hospital_scope ON lab_patient_identifiers
            USING (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid)
            WITH CHECK (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid);
        ALTER TABLE lab_tests ENABLE ROW LEVEL SECURITY;
        ALTER TABLE lab_tests FORCE ROW LEVEL SECURITY;
        CREATE POLICY lab_tests_hospital_scope ON lab_tests
            USING (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid)
            WITH CHECK (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid);
        ALTER TABLE lab_orders ENABLE ROW LEVEL SECURITY;
        ALTER TABLE lab_orders FORCE ROW LEVEL SECURITY;
        CREATE POLICY lab_orders_hospital_scope ON lab_orders
            USING (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid)
            WITH CHECK (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid);
        ALTER TABLE lab_order_items ENABLE ROW LEVEL SECURITY;
        ALTER TABLE lab_order_items FORCE ROW LEVEL SECURITY;
        CREATE POLICY lab_order_items_hospital_scope ON lab_order_items
            USING (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid)
            WITH CHECK (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid);
        """
    )


def downgrade() -> None:
    _execute_script(
        """
        DROP TABLE lab_order_items;
        DROP TABLE lab_orders;
        DROP TABLE lab_tests;
        DROP TABLE lab_patient_identifiers;
        DROP TABLE lab_patients;
        """
    )
