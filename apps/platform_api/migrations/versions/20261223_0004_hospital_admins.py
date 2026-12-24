"""Add hospital administrators: admin flag on memberships and hospital-bound invitations."""

from alembic import op
import sqlalchemy as sa


revision = "20261223_0004"
down_revision = "20261223_0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "hospital_memberships",
        sa.Column("is_admin", sa.Boolean(), nullable=False, server_default=sa.text("FALSE")),
    )
    op.add_column(
        "platform_invitations",
        sa.Column("hospital_id", sa.Uuid(), nullable=True),
    )
    op.add_column(
        "platform_invitations",
        sa.Column("is_hospital_admin", sa.Boolean(), nullable=False, server_default=sa.text("FALSE")),
    )
    op.create_foreign_key(
        "platform_invitations_hospital_fk",
        "platform_invitations",
        "hospitals",
        ["hospital_id"],
        ["id"],
        ondelete="CASCADE",
    )
    # A hospital may have at most one active administrator.
    op.execute(
        """
        CREATE UNIQUE INDEX hospital_memberships_one_admin_per_hospital
        ON hospital_memberships (hospital_id)
        WHERE is_active AND is_admin
        """
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS hospital_memberships_one_admin_per_hospital")
    op.drop_constraint("platform_invitations_hospital_fk", "platform_invitations", type_="foreignkey")
    op.drop_column("platform_invitations", "is_hospital_admin")
    op.drop_column("platform_invitations", "hospital_id")
    op.drop_column("hospital_memberships", "is_admin")
