from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.deps import admin, get_db
from app.models import User
from app.schemas import UserCreate, UserOut, UserUpdate
from app.services.audit import record

router = APIRouter()


@router.get("", response_model=list[UserOut])
def list_users(_: User = Depends(admin), db: Session = Depends(get_db)) -> list[User]:
    return list(db.scalars(select(User).order_by(User.id)))


@router.post("", response_model=UserOut, status_code=201)
def create_user(body: UserCreate, actor: User = Depends(admin), db: Session = Depends(get_db)) -> User:
    if db.scalar(select(User).where(func.lower(User.email) == body.email.lower())):
        raise HTTPException(status.HTTP_409_CONFLICT, "Email already registered")
    user = User(email=body.email.lower(), password_hash=hash_password(body.password), role=body.role)
    db.add(user)
    try:
        db.flush()
    except IntegrityError as exc:  # pragma: no cover - race
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Email already registered") from exc
    record(db, actor, "create", "user", user.id, f"role={user.role.value}")
    db.commit()
    return user


@router.patch("/{user_id}", response_model=UserOut)
def update_user(user_id: int, body: UserUpdate, actor: User = Depends(admin), db: Session = Depends(get_db)) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    if user.id == actor.id and (body.is_active is False or (body.role and body.role != user.role)):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You cannot demote or deactivate yourself")
    changes = []
    if body.role is not None and body.role != user.role:
        user.role = body.role
        user.token_version += 1
        changes.append(f"role={body.role.value}")
    if body.is_active is not None and body.is_active != user.is_active:
        user.is_active = body.is_active
        user.token_version += 1
        changes.append(f"is_active={body.is_active}")
    if body.password is not None:
        user.password_hash = hash_password(body.password)
        user.token_version += 1
        changes.append("password")
    record(db, actor, "update", "user", user.id, ",".join(changes))
    db.commit()
    return user
