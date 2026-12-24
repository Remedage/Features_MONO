"""Enforce a single active hospital membership per platform user."""

from alembic import op


revision = "20261223_0003"
down_revision = "20261223_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Keep the most recently created active membership per user and deactivate
    # any older duplicates so the partial unique index can be created.
    op.execute(
        """
        UPDATE hospital_memberships AS m
        SET is_active = FALSE
        WHERE m.is_active AND EXISTS (
            SELECT 1 FROM hospital_memberships AS newer
            WHERE newer.user_id = m.user_id
              AND newer.is_active
              AND (newer.created_at, newer.id) > (m.created_at, m.id)
        )
        """
    )
    op.execute(
        """
        CREATE UNIQUE INDEX hospital_memberships_one_active_per_user
        ON hospital_memberships (user_id)
        WHERE is_active
        """
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS hospital_memberships_one_active_per_user")
