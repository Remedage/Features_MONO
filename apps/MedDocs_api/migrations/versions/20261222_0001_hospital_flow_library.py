"""Create system templates and hospital-private reusable flows."""

from alembic import op

revision = "20261222_0001"
down_revision = None
branch_labels = None
depends_on = None


def _execute_script(script: str) -> None:
    for statement in script.split(";"):
        if statement.strip():
            op.execute(statement)


def upgrade() -> None:
    _execute_script(
        """
        CREATE TABLE templates (
            id UUID PRIMARY KEY,
            slug VARCHAR(100) NOT NULL UNIQUE,
            title VARCHAR(160) NOT NULL,
            category VARCHAR(160) NOT NULL,
            description VARCHAR(1000) NOT NULL,
            sections JSONB NOT NULL,
            tags JSONB NOT NULL DEFAULT '[]'::jsonb,
            visibility VARCHAR(20) NOT NULL CHECK (visibility = 'system'),
            status VARCHAR(20) NOT NULL CHECK (status IN ('draft', 'published', 'archived')),
            owner_id VARCHAR(128),
            version INTEGER NOT NULL CHECK (version >= 1),
            created_at TIMESTAMPTZ NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL
        );
        CREATE INDEX template_marketplace_lookup ON templates (visibility, status, category);

        CREATE TABLE customized_templates (
            id UUID PRIMARY KEY,
            slug VARCHAR(100) NOT NULL,
            title VARCHAR(160) NOT NULL,
            category VARCHAR(160) NOT NULL,
            description VARCHAR(1000) NOT NULL,
            sections JSONB NOT NULL,
            tags JSONB NOT NULL DEFAULT '[]'::jsonb,
            based_on_template_id UUID NOT NULL REFERENCES templates(id),
            based_on_version INTEGER NOT NULL CHECK (based_on_version >= 1),
            hospital_id UUID NOT NULL,
            owner_id VARCHAR(128) NOT NULL,
            version INTEGER NOT NULL CHECK (version >= 1),
            visibility VARCHAR(20) NOT NULL CHECK (visibility = 'private'),
            status VARCHAR(20) NOT NULL CHECK (status IN ('draft', 'published', 'archived')),
            created_at TIMESTAMPTZ NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL,
            UNIQUE (hospital_id, slug)
        );
        CREATE INDEX custom_templates_by_hospital ON customized_templates (hospital_id, updated_at DESC);
        CREATE INDEX custom_templates_by_source ON customized_templates (based_on_template_id);

        CREATE TABLE workflows (
            id UUID PRIMARY KEY,
            hospital_id UUID NOT NULL,
            owner_id VARCHAR(128) NOT NULL,
            title VARCHAR(160) NOT NULL,
            description VARCHAR(1000) NOT NULL DEFAULT '',
            steps JSONB NOT NULL,
            version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
            created_at TIMESTAMPTZ NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL
        );
        CREATE INDEX workflows_by_hospital_recent ON workflows (hospital_id, updated_at DESC);

        CREATE TABLE audit_events (
            id UUID PRIMARY KEY,
            actor_id VARCHAR(128) NOT NULL,
            action VARCHAR(80) NOT NULL,
            resource_type VARCHAR(32) NOT NULL,
            resource_id UUID NOT NULL,
            occurred_at TIMESTAMPTZ NOT NULL,
            details JSONB NOT NULL DEFAULT '{}'::jsonb
        );
        CREATE INDEX audit_by_resource ON audit_events (resource_type, resource_id, occurred_at DESC);
        CREATE INDEX audit_by_actor_recent ON audit_events (actor_id, occurred_at DESC);
        """
    )


def downgrade() -> None:
    _execute_script(
        """
        DROP TABLE audit_events;
        DROP TABLE workflows;
        DROP TABLE customized_templates;
        DROP TABLE templates;
        """
    )
