"""Authentication endpoints for the MedDocs API."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from auth import AuthenticatedUser, require_authenticated_user


router = APIRouter(prefix="/api/auth", tags=["authentication"])


class AuthenticatedUserResponse(BaseModel):
    """Minimal response for the signed-in navigation; omits unrelated Google claims."""

    subject: str


@router.get("/me", response_model=AuthenticatedUserResponse)
async def get_current_user(
    current_user: AuthenticatedUser = Depends(require_authenticated_user),
) -> AuthenticatedUserResponse:
    """Return the verified identity used by the navigation sign-in and private-library views."""

    return AuthenticatedUserResponse(subject=current_user.subject)
