import hashlib
import hmac
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Annotated
from uuid import UUID

from fastapi import Depends, HTTPException, Request, status
from pwdlib import PasswordHash
from sqlalchemy import case, select
from sqlalchemy.orm import Session

from db import get_db
from models import LoginSessionRecord, User, Workspace, WorkspaceMembership
from settings import session_ttl_hours


SESSION_COOKIE_NAME = 'remedage_session'
password_hash = PasswordHash.recommended()


def token_digest(token: str) -> str:
    return hashlib.sha256(token.encode('utf-8')).hexdigest()


@dataclass
class AuthIdentity:
    user: User
    login_session: LoginSessionRecord
    csrf_token: str
    workspace: Workspace
    membership: WorkspaceMembership

    @property
    def owner_id(self) -> UUID:
        return self.workspace.owner_user_id


def unauthorized() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail='Authentication required.',
        headers={'WWW-Authenticate': 'Session'},
    )


def get_current_identity(
    request: Request,
    db: Annotated[Session, Depends(get_db)],
) -> AuthIdentity:
    session_cookie = request.cookies.get(SESSION_COOKIE_NAME)
    if not session_cookie:
        raise unauthorized()

    login_session = db.scalar(
        select(LoginSessionRecord).where(
            LoginSessionRecord.token_hash == token_digest(session_cookie),
            LoginSessionRecord.revoked_at.is_(None),
            LoginSessionRecord.expires_at > datetime.now(timezone.utc),
        )
    )
    if login_session is None:
        raise unauthorized()

    user = db.get(User, login_session.user_id)
    if user is None or not user.is_active:
        raise unauthorized()

    csrf_token = request.headers.get('X-CSRF-Token', '')
    if request.method not in {'GET', 'HEAD', 'OPTIONS'}:
        if not csrf_token or not hmac.compare_digest(csrf_token, login_session.csrf_token):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail='CSRF validation failed.')

    membership = db.scalar(
        select(WorkspaceMembership).where(
            WorkspaceMembership.user_id == user.id,
            WorkspaceMembership.workspace_id == login_session.workspace_id,
        )
    )
    if membership is None:
        membership = _default_membership(db, user)
        if membership is None:
            membership = _create_personal_workspace(db, user)
        login_session.workspace_id = membership.workspace_id
        db.flush()
    workspace = db.get(Workspace, membership.workspace_id)
    if workspace is None:
        raise unauthorized()

    return AuthIdentity(
        user=user,
        login_session=login_session,
        csrf_token=csrf_token,
        workspace=workspace,
        membership=membership,
    )


CurrentIdentity = Annotated[AuthIdentity, Depends(get_current_identity)]


def _default_membership(db: Session, user: User) -> WorkspaceMembership | None:
    return db.scalar(
        select(WorkspaceMembership)
        .join(Workspace, Workspace.id == WorkspaceMembership.workspace_id)
        .where(WorkspaceMembership.user_id == user.id)
        .order_by(
            case((WorkspaceMembership.role == 'owner', 0), else_=1),
            Workspace.created_at,
            Workspace.id,
        )
        .limit(1)
    )


def _create_personal_workspace(db: Session, user: User) -> WorkspaceMembership:
    workspace = db.scalar(select(Workspace).where(Workspace.owner_user_id == user.id))
    if workspace is None:
        workspace = Workspace(name='Care team calendar', owner_user_id=user.id)
        db.add(workspace)
        db.flush()
    membership = WorkspaceMembership(workspace_id=workspace.id, user_id=user.id, role='owner')
    db.add(membership)
    db.flush()
    return membership


def create_login_session(
    db: Session,
    user: User,
    workspace_id: UUID | None = None,
) -> tuple[LoginSessionRecord, str, str]:
    if workspace_id is None:
        membership = _default_membership(db, user)
        if membership is None:
            membership = _create_personal_workspace(db, user)
        workspace_id = membership.workspace_id
    elif db.scalar(select(WorkspaceMembership.workspace_id).where(
        WorkspaceMembership.user_id == user.id,
        WorkspaceMembership.workspace_id == workspace_id,
    )) is None:
        raise ValueError('The user is not a member of the selected workspace.')

    raw_session_token = secrets.token_urlsafe(32)
    raw_csrf_token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    login_session = LoginSessionRecord(
        user_id=user.id,
        workspace_id=workspace_id,
        token_hash=token_digest(raw_session_token),
        csrf_token=raw_csrf_token,
        created_at=now,
        expires_at=now + timedelta(hours=session_ttl_hours()),
    )
    db.add(login_session)
    db.flush()
    return login_session, raw_session_token, raw_csrf_token
