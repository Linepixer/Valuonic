from sqlalchemy.orm import Session
import bcrypt
import uuid

from app.core.emails import normalize_email
from app.core.passwords import MAX_BYTES
from app.models.user import User
from app.schemas.user import UserCreate

def get_password_hash(password: str) -> str:
    pwd_bytes = password.encode('utf-8')
    salt = bcrypt.gensalt()
    hashed_password = bcrypt.hashpw(password=pwd_bytes, salt=salt)
    return hashed_password.decode('utf-8')

def verify_password(plain_password: str, hashed_password: str | None) -> bool:
    # Google-only accounts (and accounts whose unverified password was revoked) have no hash.
    if not hashed_password:
        return False
    password_byte_enc = plain_password.encode('utf-8')
    # bcrypt would raise an error, and no saved password can be this long.
    if len(password_byte_enc) > MAX_BYTES:
        return False
    hashed_password_byte_enc = hashed_password.encode('utf-8')
    return bcrypt.checkpw(password_byte_enc, hashed_password_byte_enc)

def get_user_by_email(db: Session, email: str) -> User | None:
    return db.query(User).filter(User.email == normalize_email(email)).first()

def create_user(db: Session, user: UserCreate) -> User:
    hashed_password = get_password_hash(user.password)
    
    db_user = User(
        id=uuid.uuid4(),
        email=user.email,
        name=user.name,
        hashed_password=hashed_password,
        is_active=True
    )
    
    db.add(db_user)
    db.commit()
    db.refresh(db_user)
    
    return db_user

def change_user_password(db: Session, user: User, current_password: str, new_password: str) -> bool:
    if not verify_password(current_password, user.hashed_password):
        return False
    
    user.hashed_password = get_password_hash(new_password)
    db.commit()
    db.refresh(user)
    return True
