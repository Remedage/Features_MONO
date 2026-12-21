"""Password hashing and opaque session token helpers."""

from __future__ import annotations

import hashlib
import hmac
import secrets


SCRYPT_N = 1 << 17
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_MAXMEM = 256 * 1024 * 1024
SESSION_TOKEN_BYTES = 32


def hash_password(password: str) -> str:
    """Hash a password before storing it for the workspace sign-in flow."""
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        maxmem=SCRYPT_MAXMEM,
        dklen=64,
    )
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${salt.hex()}${digest.hex()}"


def verify_password(password: str, encoded_hash: str) -> bool:
    """Check a submitted sign-in password against its stored scrypt hash."""
    try:
        algorithm, n_value, r_value, p_value, salt_hex, digest_hex = encoded_hash.split("$")
        if algorithm != "scrypt":
            return False
        n_value, r_value, p_value = int(n_value), int(r_value), int(p_value)
        if (n_value, r_value, p_value) != (SCRYPT_N, SCRYPT_R, SCRYPT_P):
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(digest_hex)
        actual = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=n_value,
            r=r_value,
            p=p_value,
            maxmem=SCRYPT_MAXMEM,
            dklen=len(expected),
        )
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError, OverflowError):
        return False


def new_session_token() -> str:
    """Create the opaque cookie value used to authenticate browser API calls."""
    return secrets.token_urlsafe(SESSION_TOKEN_BYTES)


def hash_session_token(token: str) -> str:
    """Hash a session cookie before storing or looking it up in PostgreSQL."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()
