from uuid import UUID

from fastapi import Depends, HTTPException, status, Request, Response
from sqlalchemy.orm import Session
from jwt.exceptions import InvalidTokenError

from app.database import get_db
from app.core import security
from app.models.user import User
from app.services import session_service

def get_current_user(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Tu sesión venció. Volvé a ingresar.",
    )

    token = request.cookies.get(session_service.AUTH_COOKIE_NAME)
    if not token:
        raise credentials_exception

    try:
        payload = security.decode_token(token)
        # Emailed tokens (verification, reset, deletion) share the signing key; only explicit session tokens may authenticate.
        if payload.get("type") != security.SESSION_TOKEN_TYPE:
            raise credentials_exception
        user_id = UUID(payload["sub"])
        session_id = UUID(payload["sid"])
    except (InvalidTokenError, KeyError, ValueError, TypeError):
        raise credentials_exception

    session = session_service.get_active_session(db, session_id, user_id)
    if session is None:
        raise credentials_exception

    user = db.query(User).filter(User.id == user_id).first()
    if user is None or not user.is_active:
        raise credentials_exception

    # Short sessions end when they said they would. Tokens from before this choice existed don't have the field.
    if payload.get("remember", True):
        session_service.renew_if_due(db, response, session)
    request.state.session_id = session.id
    return user

def get_current_superadmin(current_user: User = Depends(get_current_user)):
    if not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tenés permisos para hacer esto"
        )
    return current_user
