"""Create the central platform identity and service-access registry."""

from alembic import op

revision = "20261222_0001"
down_revision = None
branch_labels = None
depends_on = None


def _execute_script(script: str) -> None:
    """Run one DDL command at a time for PostgreSQL drivers that reject batches."""
    for statement in script.split(";"):
        if statement.strip():
            op.execute(statement)


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto")
    _execute_script(
        """
        CREATE TABLE platform_users (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            oidc_issuer TEXT NOT NULL,
            oidc_subject TEXT NOT NULL,
            email TEXT,
            email_verified BOOLEAN NOT NULL DEFAULT FALSE,
            display_name TEXT NOT NULL,
            global_role TEXT NOT NULL DEFAULT 'user'
                CHECK (global_role IN ('user', 'platform_superadmin')),
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            UNIQUE (oidc_issuer, oidc_subject)
        );

        CREATE INDEX platform_users_email_lookup ON platform_users (lower(email));

        CREATE TABLE platform_invitations (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            email TEXT NOT NULL,
            display_name TEXT NOT NULL,
            keycloak_user_id TEXT,
            status TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'accepted', 'cancelled', 'expired')),
            created_by_user_id UUID NOT NULL REFERENCES platform_users(id) ON DELETE RESTRICT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            expires_at TIMESTAMPTZ NOT NULL,
            accepted_by_user_id UUID REFERENCES platform_users(id) ON DELETE SET NULL
        );

        CREATE UNIQUE INDEX platform_pending_invitation_email
            ON platform_invitations (lower(email)) WHERE status = 'pending';

        CREATE TABLE hospitals (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            name TEXT NOT NULL,
            slug TEXT NOT NULL UNIQUE,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_by_user_id UUID NOT NULL REFERENCES platform_users(id) ON DELETE RESTRICT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE TABLE hospital_services (
            hospital_id UUID NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
            service_code TEXT NOT NULL CHECK (service_code IN ('meddocs', 'ptmanage', 'scheduler')),
            is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
            updated_by_user_id UUID NOT NULL REFERENCES platform_users(id) ON DELETE RESTRICT,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            PRIMARY KEY (hospital_id, service_code)
        );

        CREATE TABLE hospital_memberships (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            hospital_id UUID NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
            user_id UUID NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_by_user_id UUID NOT NULL REFERENCES platform_users(id) ON DELETE RESTRICT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            UNIQUE (hospital_id, user_id)
        );

        CREATE INDEX hospital_memberships_by_user ON hospital_memberships (user_id, is_active);

        CREATE TABLE service_grants (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            hospital_id UUID NOT NULL,
            user_id UUID NOT NULL,
            service_code TEXT NOT NULL,
            role_code TEXT NOT NULL CHECK (role_code IN ('doctor_nurse', 'admin')),
            is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
            granted_by_user_id UUID NOT NULL REFERENCES platform_users(id) ON DELETE RESTRICT,
            granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT service_grants_membership_fk
                FOREIGN KEY (hospital_id, user_id)
                REFERENCES hospital_memberships(hospital_id, user_id) ON DELETE CASCADE,
            CONSTRAINT service_grants_service_fk
                FOREIGN KEY (hospital_id, service_code)
                REFERENCES hospital_services(hospital_id, service_code) ON DELETE CASCADE,
            UNIQUE (hospital_id, user_id, service_code)
        );

        CREATE INDEX service_grants_for_user ON service_grants (user_id, hospital_id, is_enabled);

        CREATE TABLE platform_sessions (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id UUID NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
            token_hash CHAR(64) NOT NULL UNIQUE,
            csrf_token VARCHAR(64) NOT NULL,
            active_hospital_id UUID REFERENCES hospitals(id) ON DELETE SET NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            idle_expires_at TIMESTAMPTZ NOT NULL,
            expires_at TIMESTAMPTZ NOT NULL,
            revoked_at TIMESTAMPTZ
        );

        CREATE INDEX platform_sessions_by_user ON platform_sessions (user_id, expires_at);

        CREATE TABLE oidc_login_transactions (
            state_hash CHAR(64) PRIMARY KEY,
            nonce TEXT NOT NULL,
            code_verifier TEXT NOT NULL,
            return_to TEXT NOT NULL DEFAULT '/',
            redirect_uri TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            expires_at TIMESTAMPTZ NOT NULL
        );

        CREATE TABLE platform_audit_events (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            actor_user_id UUID REFERENCES platform_users(id) ON DELETE SET NULL,
            hospital_id UUID REFERENCES hospitals(id) ON DELETE SET NULL,
            action_code TEXT NOT NULL,
            resource_type TEXT NOT NULL,
            resource_id UUID,
            occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            details JSONB NOT NULL DEFAULT '{}'::jsonb
        );

        CREATE INDEX platform_audit_by_hospital ON platform_audit_events (hospital_id, occurred_at DESC);
        CREATE INDEX platform_audit_by_actor ON platform_audit_events (actor_user_id, occurred_at DESC);
        """
    )


def downgrade() -> None:
    _execute_script(
        """
        DROP TABLE platform_audit_events;
        DROP TABLE platform_invitations;
        DROP TABLE oidc_login_transactions;
        DROP TABLE platform_sessions;
        DROP TABLE service_grants;
        DROP TABLE hospital_memberships;
        DROP TABLE hospital_services;
        DROP TABLE hospitals;
        DROP TABLE platform_users;
        """
    )
