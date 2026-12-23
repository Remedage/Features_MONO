"""Remove the obsolete Keycloak invitation reference after moving to Auth0."""

from alembic import op
import sqlalchemy as sa


revision = "20261223_0002"
down_revision = "20261222_0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_column("platform_invitations", "keycloak_user_id")


def downgrade() -> None:
    op.add_column("platform_invitations", sa.Column("keycloak_user_id", sa.Text(), nullable=True))
