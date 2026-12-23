"""Link scheduler workspaces to hospitals and remove local authentication state."""

from alembic import op
import sqlalchemy as sa

revision = '20261222_0002'
down_revision = 'd92c740a51bf'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('workspaces', sa.Column('hospital_id', sa.Uuid(as_uuid=True), nullable=False))
    op.create_index('ix_workspaces_hospital_id', 'workspaces', ['hospital_id'])
    op.drop_constraint('uq_workspaces_owner_user_id', 'workspaces', type_='unique')
    op.drop_table('login_sessions')
    op.drop_index('ix_users_google_subject', table_name='users')
    op.drop_column('users', 'google_subject')
    op.drop_column('users', 'password_hash')


def downgrade() -> None:
    op.add_column('users', sa.Column('password_hash', sa.Text(), nullable=False, server_default=''))
    op.add_column('users', sa.Column('google_subject', sa.String(length=255), nullable=True))
    op.create_index('ix_users_google_subject', 'users', ['google_subject'], unique=True)
    op.create_table(
        'login_sessions',
        sa.Column('id', sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column('user_id', sa.Uuid(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('workspace_id', sa.Uuid(as_uuid=True), sa.ForeignKey('workspaces.id', ondelete='CASCADE'), nullable=False),
        sa.Column('token_hash', sa.String(length=64), nullable=False, unique=True),
        sa.Column('csrf_token', sa.String(length=43), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('revoked_at', sa.DateTime(timezone=True)),
    )
    op.create_index('ix_login_sessions_user_id', 'login_sessions', ['user_id'])
    op.create_index('ix_login_sessions_workspace_id', 'login_sessions', ['workspace_id'])
    op.create_index('ix_login_sessions_token_hash', 'login_sessions', ['token_hash'], unique=True)
    op.create_index('ix_login_sessions_expires_at', 'login_sessions', ['expires_at'])
    op.create_unique_constraint('uq_workspaces_owner_user_id', 'workspaces', ['owner_user_id'])
    op.drop_index('ix_workspaces_hospital_id', table_name='workspaces')
    op.drop_column('workspaces', 'hospital_id')
