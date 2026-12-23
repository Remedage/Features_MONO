"""Move Scheduler data scope from local workspaces to central hospital IDs."""

from alembic import op
import sqlalchemy as sa


revision = '20261223_0003'
down_revision = '20261222_0002'
branch_labels = None
depends_on = None


TENANT_TABLES = (
    'patients',
    'patient_external_identifiers',
    'reminder_preferences',
    'message_deliveries',
    'schedule_categories',
    'schedule_templates',
    'scheduled_events',
)


def upgrade() -> None:
    for table_name in TENANT_TABLES:
        op.add_column(table_name, sa.Column('hospital_id', sa.Uuid(), nullable=True))

    bind = op.get_bind()
    owner_mapping = """
        SELECT owner_user_id,
               min(hospital_id::text)::uuid AS hospital_id
        FROM workspaces
        GROUP BY owner_user_id
        HAVING count(DISTINCT hospital_id) = 1
    """
    for table_name in TENANT_TABLES:
        bind.execute(sa.text(f"""
            UPDATE {table_name} AS scoped
            SET hospital_id = mapped.hospital_id
            FROM ({owner_mapping}) AS mapped
            WHERE scoped.owner_id = mapped.owner_user_id
        """))

    for table_name in TENANT_TABLES:
        unresolved = bind.execute(sa.text(f"SELECT EXISTS (SELECT 1 FROM {table_name} WHERE hospital_id IS NULL)")).scalar()
        if unresolved:
            raise RuntimeError(
                f"Scheduler migration cannot identify a single hospital for every {table_name} row. "
                "Resolve the workspace-to-hospital mapping before retrying this migration."
            )

    # Reminder settings are now one hospital-level setting. Keep the most recently updated workspace value.
    bind.execute(sa.text("""
        DELETE FROM reminder_preferences AS older
        USING reminder_preferences AS newer
        WHERE older.hospital_id = newer.hospital_id
          AND (older.updated_at, older.owner_id::text) < (newer.updated_at, newer.owner_id::text)
    """))

    for constraint_name, table_name in (
        ('patients_owner_id_fkey', 'patients'),
        ('patient_external_identifiers_owner_id_fkey', 'patient_external_identifiers'),
        ('reminder_preferences_owner_id_fkey', 'reminder_preferences'),
        ('message_deliveries_owner_id_fkey', 'message_deliveries'),
        ('schedule_categories_owner_id_fkey', 'schedule_categories'),
        ('schedule_templates_owner_id_fkey', 'schedule_templates'),
        ('scheduled_events_owner_id_fkey', 'scheduled_events'),
    ):
        op.drop_constraint(constraint_name, table_name, type_='foreignkey')

    op.drop_constraint('uq_patient_external_source_id', 'patient_external_identifiers', type_='unique')
    op.drop_constraint('uq_schedule_categories_owner_name', 'schedule_categories', type_='unique')
    op.drop_constraint('uq_schedule_templates_owner_name', 'schedule_templates', type_='unique')
    op.drop_constraint('reminder_preferences_pkey', 'reminder_preferences', type_='primary')

    for index_name, table_name in (
        ('ix_patients_owner_id', 'patients'),
        ('ix_patients_owner_name', 'patients'),
        ('ix_patient_external_identifiers_owner_id', 'patient_external_identifiers'),
        ('ix_message_deliveries_owner_id', 'message_deliveries'),
        ('ix_message_deliveries_owner_status_scheduled', 'message_deliveries'),
        ('ix_schedule_categories_owner_id', 'schedule_categories'),
        ('ix_schedule_templates_owner_id', 'schedule_templates'),
        ('ix_scheduled_events_owner_id', 'scheduled_events'),
        ('ix_scheduled_events_owner_start', 'scheduled_events'),
    ):
        op.drop_index(index_name, table_name=table_name)

    for table_name in TENANT_TABLES:
        op.drop_column(table_name, 'owner_id')
        op.alter_column(table_name, 'hospital_id', existing_type=sa.Uuid(), nullable=False)

    op.create_primary_key('reminder_preferences_pkey', 'reminder_preferences', ['hospital_id'])
    op.create_index('ix_patients_hospital_id', 'patients', ['hospital_id'])
    op.create_index('ix_patients_hospital_name', 'patients', ['hospital_id', 'display_name'])
    op.create_index('ix_patient_external_identifiers_hospital_id', 'patient_external_identifiers', ['hospital_id'])
    op.create_index('ix_message_deliveries_hospital_id', 'message_deliveries', ['hospital_id'])
    op.create_index('ix_message_deliveries_hospital_status_scheduled', 'message_deliveries', ['hospital_id', 'status', 'scheduled_at'])
    op.create_index('ix_schedule_categories_hospital_id', 'schedule_categories', ['hospital_id'])
    op.create_index('ix_schedule_templates_hospital_id', 'schedule_templates', ['hospital_id'])
    op.create_index('ix_scheduled_events_hospital_id', 'scheduled_events', ['hospital_id'])
    op.create_index('ix_scheduled_events_hospital_start', 'scheduled_events', ['hospital_id', 'starts_at'])

    op.drop_table('workspace_invitations')
    op.drop_table('workspace_memberships')
    op.drop_table('workspaces')
    op.drop_column('users', 'is_admin')


def downgrade() -> None:
    raise RuntimeError(
        'Hospital-scoped Scheduler data cannot safely be split back into workspaces. '
        'Restore a database backup to reverse this migration.'
    )
