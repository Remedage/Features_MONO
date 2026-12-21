import hashlib
import secrets
from datetime import timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from auth import CurrentIdentity, SESSION_COOKIE_NAME, create_login_session, password_hash
from db import get_db
from models import User, Workspace, WorkspaceInvitation, WorkspaceMembership, utc_now
from schema import (
    AuthSessionRead,
    UserRead,
    WorkspaceInvitationAccept,
    WorkspaceInvitationAcceptExisting,
    WorkspaceInvitationCreate,
    WorkspaceInvitationRead,
    WorkspaceMemberRead,
    WorkspaceRead,
    WorkspaceRename,
    WorkspaceSwitch,
)
from settings import session_cookie_secure, session_ttl_hours


router = APIRouter(tags=['workspaces'])
db_dependency = Annotated[Session, Depends(get_db)]


def _invitation_token_hash(token: str) -> str:
    return hashlib.sha256(token.encode('utf-8')).hexdigest()


def _active_invitation(db: Session, token: str) -> WorkspaceInvitation:
    invitation = db.scalar(select(WorkspaceInvitation).where(
        WorkspaceInvitation.token_hash == _invitation_token_hash(token),
        WorkspaceInvitation.accepted_at.is_(None),
        WorkspaceInvitation.expires_at > utc_now(),
    ))
    if invitation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Workspace invitation was not found or has expired.')
    return invitation


def _require_workspace_owner(identity: CurrentIdentity) -> None:
    if identity.membership.role != 'owner':
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail='Workspace owner access is required.')


def _set_session_cookie(response: Response, raw_session_token: str) -> None:
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=raw_session_token,
        max_age=session_ttl_hours() * 60 * 60,
        httponly=True,
        secure=session_cookie_secure(),
        samesite='lax',
        path='/api',
    )


@router.get('/api/workspaces', response_model=list[WorkspaceRead])
def list_workspaces(identity: CurrentIdentity, db: db_dependency) -> list[WorkspaceRead]:
    rows = db.execute(
        select(Workspace, WorkspaceMembership.role, User.email)
        .join(WorkspaceMembership, WorkspaceMembership.workspace_id == Workspace.id)
        .join(User, User.id == Workspace.owner_user_id)
        .where(WorkspaceMembership.user_id == identity.user.id)
        .order_by(Workspace.name, Workspace.id)
    ).all()
    return [
        WorkspaceRead(id=workspace.id, name=workspace.name, role=role, owner_email=owner_email)
        for workspace, role, owner_email in rows
    ]


@router.put('/api/workspaces/current', response_model=WorkspaceRead)
def rename_workspace(payload: WorkspaceRename, identity: CurrentIdentity, db: db_dependency) -> WorkspaceRead:
    _require_workspace_owner(identity)
    identity.workspace.name = payload.name
    db.commit()
    return WorkspaceRead(
        id=identity.workspace.id,
        name=identity.workspace.name,
        role=identity.membership.role,
        owner_email=identity.user.email,
    )


@router.get('/api/workspaces/current/members', response_model=list[WorkspaceMemberRead])
def list_workspace_members(identity: CurrentIdentity, db: db_dependency) -> list[WorkspaceMemberRead]:
    rows = db.execute(
        select(User, WorkspaceMembership.role)
        .join(WorkspaceMembership, WorkspaceMembership.user_id == User.id)
        .where(WorkspaceMembership.workspace_id == identity.workspace.id)
        .order_by(WorkspaceMembership.role.desc(), User.email)
    ).all()
    return [WorkspaceMemberRead(id=user.id, email=user.email, role=role) for user, role in rows]


@router.post('/api/workspaces/current/invitations', response_model=WorkspaceInvitationRead, status_code=status.HTTP_201_CREATED)
def create_workspace_invitation(
    payload: WorkspaceInvitationCreate,
    identity: CurrentIdentity,
    db: db_dependency,
) -> WorkspaceInvitationRead:
    _require_workspace_owner(identity)
    if payload.email == identity.user.email:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail='That account already belongs to this workspace.')

    invited_user_id = db.scalar(select(User.id).where(User.email == payload.email))
    if invited_user_id is not None and db.scalar(select(WorkspaceMembership.user_id).where(
        WorkspaceMembership.workspace_id == identity.workspace.id,
        WorkspaceMembership.user_id == invited_user_id,
    )) is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail='That account already belongs to this workspace.')

    prior_invites = db.scalars(select(WorkspaceInvitation).where(
        WorkspaceInvitation.workspace_id == identity.workspace.id,
        WorkspaceInvitation.invited_email == payload.email,
        WorkspaceInvitation.accepted_at.is_(None),
    )).all()
    for prior in prior_invites:
        db.delete(prior)

    token = secrets.token_urlsafe(32)
    expires_at = utc_now() + timedelta(days=7)
    db.add(WorkspaceInvitation(
        workspace_id=identity.workspace.id,
        invited_email=payload.email,
        token_hash=_invitation_token_hash(token),
        created_by_id=identity.user.id,
        expires_at=expires_at,
    ))
    db.commit()
    return WorkspaceInvitationRead(email=payload.email, token=token, expires_at=expires_at)


@router.delete('/api/workspaces/current/members/{member_id}', status_code=status.HTTP_204_NO_CONTENT)
def remove_workspace_member(member_id: UUID, identity: CurrentIdentity, db: db_dependency) -> Response:
    _require_workspace_owner(identity)
    if member_id == identity.workspace.owner_user_id:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail='The workspace owner cannot be removed.')
    membership = db.get(WorkspaceMembership, (identity.workspace.id, member_id))
    if membership is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Workspace member was not found.')
    db.delete(membership)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post('/api/workspace-invitations/accept', response_model=AuthSessionRead)
def accept_invitation_as_new_user(
    payload: WorkspaceInvitationAccept,
    response: Response,
    db: db_dependency,
) -> AuthSessionRead:
    invitation = _active_invitation(db, payload.token)
    if db.scalar(select(User.id).where(User.email == invitation.invited_email)) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail='This email already has an account. Sign in first, then accept the invitation.',
        )

    user = User(
        email=invitation.invited_email,
        password_hash=password_hash.hash(payload.password),
        is_active=True,
        is_admin=False,
    )
    db.add(user)
    db.flush()
    db.add(WorkspaceMembership(workspace_id=invitation.workspace_id, user_id=user.id, role='member'))
    db.flush()
    invitation.accepted_at = utc_now()
    _, raw_session_token, csrf_token = create_login_session(db, user, workspace_id=invitation.workspace_id)
    db.commit()
    _set_session_cookie(response, raw_session_token)
    return AuthSessionRead(
        user=UserRead.model_validate(user),
        csrf_token=csrf_token,
        workspace_id=invitation.workspace_id,
    )


@router.post('/api/workspace-invitations/accept-existing', response_model=WorkspaceRead)
def accept_invitation_as_existing_user(
    payload: WorkspaceInvitationAcceptExisting,
    identity: CurrentIdentity,
    db: db_dependency,
) -> WorkspaceRead:
    invitation = _active_invitation(db, payload.token)
    if invitation.invited_email != identity.user.email:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail='The invitation belongs to another account.')

    membership = db.get(WorkspaceMembership, (invitation.workspace_id, identity.user.id))
    if membership is None:
        membership = WorkspaceMembership(
            workspace_id=invitation.workspace_id,
            user_id=identity.user.id,
            role='member',
        )
        db.add(membership)
    invitation.accepted_at = utc_now()
    workspace = db.get(Workspace, invitation.workspace_id)
    db.commit()
    return WorkspaceRead(
        id=workspace.id,
        name=workspace.name,
        role='member',
        owner_email=db.scalar(select(User.email).where(User.id == workspace.owner_user_id)),
    )
