"""add source identifiers for imported patients

Revision ID: b7e431c9a04d
Revises: a4d2d6c7e981
Create Date: 2026-12-19 00:00:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = 'b7e431c9a04d'
down_revision: Union[str, Sequence[str], None] = 'a4d2d6c7e981'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'patient_external_identifiers',
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('owner_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('patient_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('source_id', sa.String(length=80), nullable=False),
        sa.Column('external_id', sa.String(length=255), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['owner_id'], ['users.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['patient_id'], ['patients.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('owner_id', 'source_id', 'external_id', name='uq_patient_external_source_id'),
    )
    op.create_index(
        'ix_patient_external_identifiers_owner_id',
        'patient_external_identifiers',
        ['owner_id'],
    )
    op.create_index(
        'ix_patient_external_identifiers_patient_id',
        'patient_external_identifiers',
        ['patient_id'],
    )


def downgrade() -> None:
    op.drop_index('ix_patient_external_identifiers_patient_id', table_name='patient_external_identifiers')
    op.drop_index('ix_patient_external_identifiers_owner_id', table_name='patient_external_identifiers')
    op.drop_table('patient_external_identifiers')
