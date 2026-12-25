"""Allow the stock service code on hospital service assignments."""

from alembic import op

revision = "20261225_0006"
down_revision = "20261223_0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE hospital_services DROP CONSTRAINT hospital_services_service_code_check")
    op.execute(
        "ALTER TABLE hospital_services ADD CONSTRAINT hospital_services_service_code_check "
        "CHECK (service_code IN ('meddocs', 'ptmanage', 'scheduler', 'stock'))"
    )


def downgrade() -> None:
    op.execute("ALTER TABLE hospital_services DROP CONSTRAINT hospital_services_service_code_check")
    op.execute(
        "ALTER TABLE hospital_services ADD CONSTRAINT hospital_services_service_code_check "
        "CHECK (service_code IN ('meddocs', 'ptmanage', 'scheduler'))"
    )
