"""add shared workspaces and optional event labels

Revision ID: d92c740a51bf
Revises: c3a814d78920
Create Date: 2026-12-21
"""

from datetime import datetime, timezone
from typing import Sequence, Union
from uuid import uuid4

from alembic import op
import sqlalchemy as sa


revision: str = 'd92c740a51bf'
down_revision: Union[str, Sequence[str], None] = 'c3a814d78920'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'workspaces',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('name', sa.String(length=120), nullable=False),
        sa.Column('owner_user_id', sa.Uuid(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['owner_user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('owner_user_id', name='uq_workspaces_owner_user_id'),
    )
    op.create_table(
        'workspace_memberships',
        sa.Column('workspace_id', sa.Uuid(), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('role', sa.String(length=16), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("role IN ('owner', 'member')", name='ck_workspace_memberships_role'),
        sa.ForeignKeyConstraint(['workspace_id'], ['workspaces.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('workspace_id', 'user_id'),
    )
    op.create_index('ix_workspace_memberships_user_id', 'workspace_memberships', ['user_id'], unique=False)
    op.create_table(
        'workspace_invitations',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('workspace_id', sa.Uuid(), nullable=False),
        sa.Column('invited_email', sa.String(length=320), nullable=False),
        sa.Column('token_hash', sa.String(length=64), nullable=False),
        sa.Column('created_by_id', sa.Uuid(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('accepted_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['created_by_id'], ['users.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['workspace_id'], ['workspaces.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('token_hash'),
    )
    op.create_index(
        'ix_workspace_invitations_workspace_email',
        'workspace_invitations',
        ['workspace_id', 'invited_email'],
        unique=False,
    )

    op.add_column('login_sessions', sa.Column('workspace_id', sa.Uuid(), nullable=True))
    bind = op.get_bind()
    users = sa.table('users', sa.column('id', sa.Uuid()))
    workspaces = sa.table(
        'workspaces',
        sa.column('id', sa.Uuid()),
        sa.column('name', sa.String(length=120)),
        sa.column('owner_user_id', sa.Uuid()),
        sa.column('created_at', sa.DateTime(timezone=True)),
    )
    memberships = sa.table(
        'workspace_memberships',
        sa.column('workspace_id', sa.Uuid()),
        sa.column('user_id', sa.Uuid()),
        sa.column('role', sa.String(length=16)),
        sa.column('created_at', sa.DateTime(timezone=True)),
    )
    login_sessions = sa.table(
        'login_sessions',
        sa.column('user_id', sa.Uuid()),
        sa.column('workspace_id', sa.Uuid()),
    )
    now = datetime.now(timezone.utc)
    for user_id in bind.execute(sa.select(users.c.id)).scalars():
        workspace_id = uuid4()
        bind.execute(workspaces.insert().values(
            id=workspace_id,
            name='Care team calendar',
            owner_user_id=user_id,
            created_at=now,
        ))
        bind.execute(memberships.insert().values(
            workspace_id=workspace_id,
            user_id=user_id,
            role='owner',
            created_at=now,
        ))
        bind.execute(login_sessions.update().where(login_sessions.c.user_id == user_id).values(workspace_id=workspace_id))

    op.create_foreign_key(
        'fk_login_sessions_workspace_id_workspaces',
        'login_sessions',
        'workspaces',
        ['workspace_id'],
        ['id'],
        ondelete='CASCADE',
    )
    op.create_index('ix_login_sessions_workspace_id', 'login_sessions', ['workspace_id'], unique=False)
    op.alter_column('login_sessions', 'workspace_id', existing_type=sa.Uuid(), nullable=False)
    op.alter_column('scheduled_events', 'kind', existing_type=sa.String(length=24), nullable=True)
    op.alter_column('scheduled_events', 'category_id', existing_type=sa.Uuid(), nullable=True)


def downgrade() -> None:
    bind = op.get_bind()
    null_label = bind.execute(sa.text(
        'SELECT EXISTS (SELECT 1 FROM scheduled_events WHERE kind IS NULL OR category_id IS NULL)'
    )).scalar()
    if null_label:
        raise RuntimeError('Cannot downgrade while scheduled events have no category or event type.')

    op.alter_column('scheduled_events', 'category_id', existing_type=sa.Uuid(), nullable=False)
    op.alter_column('scheduled_events', 'kind', existing_type=sa.String(length=24), nullable=False)
    op.drop_index('ix_login_sessions_workspace_id', table_name='login_sessions')
    op.drop_constraint('fk_login_sessions_workspace_id_workspaces', 'login_sessions', type_='foreignkey')
    op.drop_column('login_sessions', 'workspace_id')
    op.drop_index('ix_workspace_invitations_workspace_email', table_name='workspace_invitations')
    op.drop_table('workspace_invitations')
    op.drop_index('ix_workspace_memberships_user_id', table_name='workspace_memberships')
    op.drop_table('workspace_memberships')
    op.drop_table('workspaces')
