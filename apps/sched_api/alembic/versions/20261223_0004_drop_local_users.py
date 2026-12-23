"""Drop the local users mirror; the platform registry owns identity."""

from alembic import op


revision = '20261223_0004'
down_revision = '20261223_0003'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint('scheduled_events_created_by_id_fkey', 'scheduled_events', type_='foreignkey')
    op.drop_index(op.f('ix_users_email'), table_name='users')
    op.drop_table('users')


def downgrade() -> None:
    raise RuntimeError(
        'Scheduler no longer mirrors platform users locally. '
        'Restore a database backup to reverse this migration.'
    )
