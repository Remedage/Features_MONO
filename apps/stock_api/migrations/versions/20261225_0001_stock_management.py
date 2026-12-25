"""Create hospital-scoped stock items, drug batches, equipment assets, and the movement ledger."""

from alembic import op

revision = "20261225_0001"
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
        CREATE TABLE stock_items (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            hospital_id UUID NOT NULL,
            kind TEXT NOT NULL CHECK (kind IN ('product', 'drug', 'equipment')),
            name TEXT NOT NULL,
            sku TEXT,
            category TEXT,
            unit TEXT,
            reorder_level NUMERIC(12, 3),
            notes TEXT,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE UNIQUE INDEX stock_items_hospital_sku
            ON stock_items (hospital_id, sku) WHERE sku IS NOT NULL;
        CREATE INDEX stock_items_hospital_kind
            ON stock_items (hospital_id, kind, is_active, LOWER(name));

        CREATE TABLE drug_batches (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            hospital_id UUID NOT NULL,
            item_id UUID NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
            batch_number TEXT NOT NULL,
            expiry_date DATE,
            quantity_on_hand NUMERIC(12, 3) NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
            unit_cost NUMERIC(12, 2),
            received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            created_by_user_id UUID,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            UNIQUE (hospital_id, item_id, batch_number)
        );
        CREATE INDEX drug_batches_hospital_expiry
            ON drug_batches (hospital_id, expiry_date) WHERE quantity_on_hand > 0;

        CREATE TABLE equipment_assets (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            hospital_id UUID NOT NULL,
            item_id UUID NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
            serial_number TEXT,
            status TEXT NOT NULL DEFAULT 'in_service'
                CHECK (status IN ('in_service', 'maintenance', 'retired')),
            location TEXT,
            last_maintenance_at TIMESTAMPTZ,
            next_maintenance_due DATE,
            notes TEXT,
            created_by_user_id UUID,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX equipment_assets_hospital_item
            ON equipment_assets (hospital_id, item_id, status);
        CREATE INDEX equipment_assets_hospital_maintenance
            ON equipment_assets (hospital_id, next_maintenance_due)
            WHERE status = 'in_service' AND next_maintenance_due IS NOT NULL;

        CREATE TABLE stock_movements (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            hospital_id UUID NOT NULL,
            item_id UUID NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
            movement_type TEXT NOT NULL
                CHECK (movement_type IN ('receive', 'issue', 'adjust', 'write_off', 'return')),
            quantity NUMERIC(12, 3) NOT NULL,
            batch_id UUID REFERENCES drug_batches(id) ON DELETE SET NULL,
            asset_id UUID REFERENCES equipment_assets(id) ON DELETE SET NULL,
            reason TEXT,
            note TEXT,
            actor_user_id UUID NOT NULL,
            actor_name TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX stock_movements_hospital_item
            ON stock_movements (hospital_id, item_id, created_at DESC);
        CREATE INDEX stock_movements_hospital_recent
            ON stock_movements (hospital_id, created_at DESC);

        ALTER TABLE stock_items ENABLE ROW LEVEL SECURITY;
        ALTER TABLE stock_items FORCE ROW LEVEL SECURITY;
        CREATE POLICY stock_items_hospital_scope ON stock_items
            USING (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid)
            WITH CHECK (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid);
        ALTER TABLE drug_batches ENABLE ROW LEVEL SECURITY;
        ALTER TABLE drug_batches FORCE ROW LEVEL SECURITY;
        CREATE POLICY drug_batches_hospital_scope ON drug_batches
            USING (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid)
            WITH CHECK (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid);
        ALTER TABLE equipment_assets ENABLE ROW LEVEL SECURITY;
        ALTER TABLE equipment_assets FORCE ROW LEVEL SECURITY;
        CREATE POLICY equipment_assets_hospital_scope ON equipment_assets
            USING (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid)
            WITH CHECK (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid);
        ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
        ALTER TABLE stock_movements FORCE ROW LEVEL SECURITY;
        CREATE POLICY stock_movements_hospital_scope ON stock_movements
            USING (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid)
            WITH CHECK (hospital_id = NULLIF(current_setting('app.hospital_id', true), '')::uuid);
        """
    )


def downgrade() -> None:
    _execute_script(
        """
        DROP TABLE stock_movements;
        DROP TABLE equipment_assets;
        DROP TABLE drug_batches;
        DROP TABLE stock_items;
        """
    )
