import getpass
import re
import sys

from sqlalchemy import select

from auth import password_hash
from db import SessionLocal
from models import ScheduleCategory, ScheduleTemplate, User


def main() -> int:
    email = input('Administrator email: ').strip().lower()
    if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email):
        print('Enter a valid email address.', file=sys.stderr)
        return 2

    password = getpass.getpass('Administrator password (minimum 14 characters): ')
    confirmation = getpass.getpass('Confirm password: ')
    if len(password) < 14:
        print('Use a password with at least 14 characters.', file=sys.stderr)
        return 2
    if password != confirmation:
        print('Passwords did not match.', file=sys.stderr)
        return 2

    with SessionLocal() as db:
        if db.scalar(select(User.id).where(User.email == email)) is not None:
            print('An account with that email already exists.', file=sys.stderr)
            return 2
        user = User(email=email, password_hash=password_hash.hash(password), is_active=True, is_admin=True)
        db.add(user)
        db.flush()
        categories = [
            ScheduleCategory(owner_id=user.id, name='Visit', color='#669b8d'),
            ScheduleCategory(owner_id=user.id, name='Procedure', color='#758bc0'),
            ScheduleCategory(owner_id=user.id, name='Medication', color='#aa86b8'),
            ScheduleCategory(owner_id=user.id, name='Follow-up', color='#b79766'),
        ]
        db.add_all(categories)
        db.flush()
        category_ids = {category.name: category.id for category in categories}
        db.add_all([
            ScheduleTemplate(owner_id=user.id, name='Patient visit', title='Patient visit', kind='appointment', category_id=category_ids['Visit'], duration_minutes=30),
            ScheduleTemplate(owner_id=user.id, name='Procedure', title='Procedure appointment', kind='procedure', category_id=category_ids['Procedure'], duration_minutes=60),
            ScheduleTemplate(owner_id=user.id, name='Medication reminder', title='Medication reminder', kind='medication', category_id=category_ids['Medication'], duration_minutes=15),
        ])
        db.commit()

    print('Administrator account created. The password was not written to disk.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
