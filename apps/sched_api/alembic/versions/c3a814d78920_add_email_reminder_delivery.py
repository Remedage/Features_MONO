"""add email reminder delivery and patient consent

Revision ID: c3a814d78920
Revises: b7e431c9a04d
Create Date: 2026-12-19 00:00:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c3a814d78920'
down_revision: Union[str, Sequence[str], None] = 'b7e431c9a04d'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('patients', sa.Column('email', sa.String(length=320), nullable=True))
    op.add_column('patients', sa.Column('email_consent', sa.Boolean(), server_default=sa.false(), nullable=False))
    op.add_column('patients', sa.Column('email_consent_at', sa.DateTime(timezone=True), nullable=True))

    op.create_table(
        'reminder_preferences',
        sa.Column('owner_id', sa.Uuid(), nullable=False),
        sa.Column('automation_enabled', sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column('lead_hours', sa.Integer(), server_default='24', nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint('lead_hours BETWEEN 1 AND 720', name='ck_reminder_preferences_lead_hours'),
        sa.ForeignKeyConstraint(['owner_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('owner_id'),
    )

    op.create_table(
        'message_deliveries',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('owner_id', sa.Uuid(), nullable=False),
        sa.Column('event_id', sa.Uuid(), nullable=True),
        sa.Column('patient_id', sa.Uuid(), nullable=False),
        sa.Column('channel', sa.String(length=16), nullable=False),
        sa.Column('recipient_address', sa.String(length=320), nullable=True),
        sa.Column('scheduled_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('status', sa.String(length=16), nullable=False),
        sa.Column('attempts', sa.Integer(), nullable=False),
        sa.Column('last_error', sa.String(length=160), nullable=True),
        sa.Column('sent_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("channel IN ('email')", name='ck_message_deliveries_channel'),
        sa.CheckConstraint("status IN ('queued', 'sent', 'failed', 'cancelled')", name='ck_message_deliveries_status'),
        sa.CheckConstraint('attempts BETWEEN 0 AND 3', name='ck_message_deliveries_attempts'),
        sa.ForeignKeyConstraint(['event_id'], ['scheduled_events.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['owner_id'], ['users.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['patient_id'], ['patients.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('event_id', 'patient_id', 'channel', name='uq_message_delivery_event_patient_channel'),
    )
    op.create_index('ix_message_deliveries_owner_id', 'message_deliveries', ['owner_id'])
    op.create_index(
        'ix_message_deliveries_owner_status_scheduled',
        'message_deliveries',
        ['owner_id', 'status', 'scheduled_at'],
    )


def downgrade() -> None:
    op.drop_index('ix_message_deliveries_owner_status_scheduled', table_name='message_deliveries')
    op.drop_index('ix_message_deliveries_owner_id', table_name='message_deliveries')
    op.drop_table('message_deliveries')
    op.drop_table('reminder_preferences')
    op.drop_column('patients', 'email_consent_at')
    op.drop_column('patients', 'email_consent')
    op.drop_column('patients', 'email')
