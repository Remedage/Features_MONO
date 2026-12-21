import hmac
import secrets
from typing import Annotated
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import RedirectResponse
from pwdlib import PasswordHash
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from auth import (
    CurrentIdentity,
    SESSION_COOKIE_NAME,
    create_login_session,
    password_hash,
)
from db import get_db
from google_oauth import GoogleOAuthError, verify_google_id_token
from models import LoginSessionRecord, User, WorkspaceMembership, utc_now
from schema import AuthSessionRead, LoginRequest, UserRead, WorkspaceSwitch
from settings import get_frontend_origins, get_google_client_id, session_cookie_secure, session_ttl_hours


router = APIRouter(prefix='/api/auth', tags=['authentication'])
db_dependency = Annotated[Session, Depends(get_db)]
_dummy_password_hash = PasswordHash.recommended().hash(secrets.token_urlsafe(32))


def _google_login_redirect(error: str, redirect_to: str = '/') -> RedirectResponse:
    login_url = f"{get_frontend_origins()[0].rstrip('/')}/login?{urlencode({'google_error': error, 'redirect': redirect_to})}"
    return RedirectResponse(login_url, status_code=status.HTTP_303_SEE_OTHER)


@router.get('/google/config')
def google_auth_config() -> dict[str, str | None]:
    return {'client_id': get_google_client_id()}


@router.post('/google/login')
async def google_login(request: Request, db: db_dependency) -> RedirectResponse:
    redirect_to = request.query_params.get('redirect_to', '/')
    if not redirect_to.startswith('/') or redirect_to.startswith('//') or '\\' in redirect_to or '\r' in redirect_to or '\n' in redirect_to:
        redirect_to = '/'
    client_id = get_google_client_id()
    if not client_id:
        return _google_login_redirect('not_configured', redirect_to)

    form = await request.form()
    credential = form.get('credential')
    csrf_body = form.get('g_csrf_token')
    csrf_cookie = request.cookies.get('g_csrf_token')
    if (
        not isinstance(credential, str)
        or not credential
        or not isinstance(csrf_body, str)
        or not isinstance(csrf_cookie, str)
        or not hmac.compare_digest(csrf_body, csrf_cookie)
    ):
        return _google_login_redirect('csrf_failed', redirect_to)

    try:
        claims = verify_google_id_token(credential, client_id)
    except GoogleOAuthError:
        return _google_login_redirect('failed', redirect_to)

    subject = claims.get('sub')
    email = claims.get('email')
    hosted_domain = claims.get('hd')
    if (
        not isinstance(subject, str)
        or not subject
        or claims.get('email_verified') is not True
        or not isinstance(email, str)
        or not email.strip()
    ):
        return _google_login_redirect('failed', redirect_to)

    normalized_email = email.strip().lower()
    email_domain = normalized_email.rsplit('@', maxsplit=1)[-1]
    if email_domain != 'gmail.com' and not (isinstance(hosted_domain, str) and hosted_domain.strip()):
        return _google_login_redirect('failed')

    user = db.scalar(select(User).where(User.google_subject == subject))
    if user is None:
        user = db.scalar(select(User).where(User.email == normalized_email))
    if user is None or not user.is_active:
        return _google_login_redirect('account_not_authorized', redirect_to)
    if user.google_subject is not None and not hmac.compare_digest(user.google_subject, subject):
        return _google_login_redirect('account_not_authorized', redirect_to)
    if user.google_subject is None:
        user.google_subject = subject
        try:
            db.flush()
        except IntegrityError:
            db.rollback()
            return _google_login_redirect('account_not_authorized', redirect_to)

    _, raw_session_token, _ = create_login_session(db, user)
    db.commit()
    response = RedirectResponse(f"{get_frontend_origins()[0].rstrip('/')}{redirect_to}", status_code=status.HTTP_303_SEE_OTHER)
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=raw_session_token,
        max_age=session_ttl_hours() * 60 * 60,
        httponly=True,
        secure=session_cookie_secure(),
        samesite='lax',
        path='/api',
    )
    response.delete_cookie('g_csrf_token', path='/')
    return response


@router.post('/login', response_model=AuthSessionRead)
def login(payload: LoginRequest, response: Response, db: db_dependency) -> AuthSessionRead:
    user = db.scalar(select(User).where(User.email == payload.email))
    stored_hash = user.password_hash if user is not None else _dummy_password_hash
    try:
        password_matches = password_hash.verify(payload.password, stored_hash)
    except Exception:
        password_matches = False

    if user is None or not user.is_active or not password_matches:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail='Invalid email or password.',
            headers={'WWW-Authenticate': 'Session'},
        )

    login_session, raw_session_token, raw_csrf_token = create_login_session(db, user)
    db.commit()
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=raw_session_token,
        max_age=session_ttl_hours() * 60 * 60,
        httponly=True,
        secure=session_cookie_secure(),
        samesite='lax',
        path='/api',
    )
    return AuthSessionRead(
        user=UserRead.model_validate(user),
        csrf_token=raw_csrf_token,
        workspace_id=login_session.workspace_id,
    )


@router.get('/session', response_model=AuthSessionRead)
def current_session(identity: CurrentIdentity) -> AuthSessionRead:
    return AuthSessionRead(
        user=UserRead.model_validate(identity.user),
        csrf_token=identity.login_session.csrf_token,
        workspace_id=identity.workspace.id,
    )


@router.put('/workspace', response_model=AuthSessionRead)
def switch_workspace(payload: WorkspaceSwitch, identity: CurrentIdentity, db: db_dependency) -> AuthSessionRead:
    membership = db.scalar(select(WorkspaceMembership).where(
        WorkspaceMembership.user_id == identity.user.id,
        WorkspaceMembership.workspace_id == payload.workspace_id,
    ))
    if membership is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Workspace was not found.')

    session = db.get(LoginSessionRecord, identity.login_session.id)
    if session is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail='Authentication required.')
    session.workspace_id = payload.workspace_id
    db.commit()
    return AuthSessionRead(
        user=UserRead.model_validate(identity.user),
        csrf_token=session.csrf_token,
        workspace_id=payload.workspace_id,
    )


@router.post('/logout')
def logout(response: Response, identity: CurrentIdentity, db: db_dependency) -> dict[str, bool]:
    session = db.get(LoginSessionRecord, identity.login_session.id)
    if session is not None and session.revoked_at is None:
        session.revoked_at = utc_now()
        db.commit()
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        httponly=True,
        secure=session_cookie_secure(),
        samesite='lax',
        path='/api',
    )
    return {'ok': True}
