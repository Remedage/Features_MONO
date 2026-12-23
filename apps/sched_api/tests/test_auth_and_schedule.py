from datetime import date, datetime, time, timedelta, timezone
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.engine import make_url

import auth
from routes import connectors as connector_routes
from db import SessionLocal
from main import app
from models import (
    MessageDelivery,
    Patient,
    PatientExternalIdentifier,
    ReminderPreference,
    ScheduleCategory,
    ScheduleTemplate,
    ScheduledEvent,
    event_patients,
)
from messaging import delivery as delivery_service
from scheduling import resolve_wall_time
from settings import get_database_url


TEST_DATABASE_NAME = 'remedage_scheduler_test'
HOSPITAL_A = UUID('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
HOSPITAL_B = UUID('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
TEST_CSRF_TOKEN = 'synthetic-platform-csrf-token'
# token -> platform principal returned by the fake introspection endpoint
PRINCIPALS: dict[str, dict] = {}


@pytest.fixture(autouse=True)
def clean_disposable_database(monkeypatch):
    database_name = make_url(get_database_url()).database
    if database_name != TEST_DATABASE_NAME:
        raise RuntimeError(f'Tests require DATABASE_URL to target {TEST_DATABASE_NAME!r}; refusing to modify another database.')
    with SessionLocal() as db:
        db.execute(delete(event_patients))
        db.execute(delete(ScheduledEvent))
        db.execute(delete(ScheduleTemplate))
        db.execute(delete(ScheduleCategory))
        db.execute(delete(MessageDelivery))
        db.execute(delete(ReminderPreference))
        db.execute(delete(PatientExternalIdentifier))
        db.execute(delete(Patient))
        db.commit()
    PRINCIPALS.clear()

    def fake_platform_introspection(token: str, action: str, csrf_token: str | None):
        principal = PRINCIPALS.get(token)
        if principal is None:
            raise HTTPException(status_code=401, detail='Portal session expired or revoked.')
        if action == 'write':
            if csrf_token != TEST_CSRF_TOKEN:
                raise HTTPException(status_code=403, detail='CSRF validation failed.')
            if principal['service_role'] == 'admin':
                raise HTTPException(status_code=403, detail='Admin service role is read-only.')
        return {
            'user_id': str(principal['user_id']),
            'display_name': 'Synthetic Scheduler User',
            'email': 'synthetic@example.invalid',
            'hospital_id': str(principal['hospital_id']),
            'hospital_name': principal['hospital_name'],
            'service_role': principal['service_role'],
            'global_role': 'user',
        }

    monkeypatch.setattr(auth, '_introspect', fake_platform_introspection)


def sign_in(
    client: TestClient,
    *,
    hospital_id: UUID = HOSPITAL_A,
    hospital_name: str = 'Synthetic Hospital A',
    service_role: str = 'doctor_nurse',
) -> str:
    """Attach a synthetic platform session cookie for the given principal."""
    token = f'test-platform-session-{uuid4()}'
    PRINCIPALS[token] = {
        'user_id': uuid4(),
        'hospital_id': hospital_id,
        'hospital_name': hospital_name,
        'service_role': service_role,
    }
    client.cookies.set('remedage_platform_session', token)
    return TEST_CSRF_TOKEN


def add_patient(client: TestClient, csrf_token: str, name: str = 'Synthetic Patient') -> str:
    response = client.post(
        '/api/patients',
        json={'display_name': name},
        headers={'X-Platform-CSRF': csrf_token},
    )
    assert response.status_code == 201
    return response.json()['id']


def add_category(client: TestClient, csrf_token: str) -> str:
    response = client.post(
        '/api/categories',
        json={'name': 'Test visit', 'color': '#668877'},
        headers={'X-Platform-CSRF': csrf_token},
    )
    assert response.status_code == 201
    return response.json()['id']


def event_payload(patient_id: str, category_id: str | None, **overrides) -> dict:
    payload = {
        'title': 'Synthetic appointment',
        'notes': '',
        'kind': 'appointment',
        'category_id': category_id,
        'local_date': '2026-12-18',
        'local_time': '09:00',
        'time_zone': 'Africa/Lagos',
        'fold': 0,
        'duration_minutes': 30,
        'patient_ids': [patient_id],
    }
    payload.update(overrides)
    return payload


def test_schedule_routes_require_a_session_and_csrf():
    with TestClient(app) as client:
        assert client.get('/api/patients').status_code == 401
        assert client.post('/api/patients', json={'display_name': 'Synthetic'}).status_code == 401

        csrf_token = sign_in(client)
        assert client.get('/api/patients').status_code == 200
        assert client.post('/api/patients', json={'display_name': 'Synthetic'}).status_code == 403

        patient_id = add_patient(client, csrf_token)
        assert UUID(patient_id)


def test_admin_service_role_is_read_only():
    with TestClient(app) as client:
        csrf_token = sign_in(client, service_role='admin')
        assert client.get('/api/patients').status_code == 200
        assert client.post(
            '/api/patients',
            json={'display_name': 'Synthetic'},
            headers={'X-Platform-CSRF': csrf_token},
        ).status_code == 403
        assert client.get('/api/patients').json() == []


def test_ptmanage_patient_sync_is_idempotent_and_hospital_scoped(monkeypatch):
    references = [
        {'id': 'pt-001', 'display_name': 'Synthetic Import Patient'},
        {'id': 'pt-002', 'display_name': 'Synthetic Second Patient'},
    ]

    def fake_ptmanage_references(_request, limit=500, offset=0):
        return references[offset:offset + limit]

    monkeypatch.setattr(connector_routes, '_request_ptmanage_references', fake_ptmanage_references)
    with TestClient(app) as hospital_a_client, TestClient(app) as hospital_b_client:
        assert hospital_a_client.post('/api/connectors/patients/sync').status_code == 401
        csrf_a = sign_in(hospital_a_client, hospital_name='Synthetic Hospital A')
        csrf_b = sign_in(
            hospital_b_client,
            hospital_id=HOSPITAL_B,
            hospital_name='Synthetic Hospital B',
        )

        first = hospital_a_client.post(
            '/api/connectors/patients/sync',
            headers={'X-Platform-CSRF': csrf_a},
        )
        assert first.status_code == 200
        assert first.json()['created'] == 2
        assert first.json()['updated'] == 0
        first_patient_id = first.json()['patients'][0]['id']

        references[0]['display_name'] = 'Updated Synthetic Patient'
        repeated = hospital_a_client.post(
            '/api/connectors/patients/sync',
            headers={'X-Platform-CSRF': csrf_a},
        )
        assert repeated.status_code == 200
        assert repeated.json()['created'] == 0
        assert repeated.json()['updated'] == 1
        assert repeated.json()['unchanged'] == 1
        assert repeated.json()['patients'][0]['id'] == first_patient_id

        other_sync = hospital_b_client.post(
            '/api/connectors/patients/sync',
            headers={'X-Platform-CSRF': csrf_b},
        )
        assert other_sync.status_code == 200
        assert other_sync.json()['created'] == 2
        assert {patient['display_name'] for patient in hospital_b_client.get('/api/patients').json()} == {
            'Updated Synthetic Patient', 'Synthetic Second Patient',
        }

        with SessionLocal() as db:
            hospital_b_ids = set(db.scalars(select(Patient.id).where(Patient.hospital_id == HOSPITAL_B)))
        synced_b_ids = {UUID(patient['id']) for patient in other_sync.json()['patients']}
        assert synced_b_ids <= hospital_b_ids


def configure_test_email_delivery(monkeypatch):
    monkeypatch.setenv('MESSAGE_DELIVERY_ENABLED', 'true')
    monkeypatch.setenv('SMTP_HOST', 'localhost')
    monkeypatch.setenv('SMTP_PORT', '587')
    monkeypatch.setenv('SMTP_FROM_EMAIL', 'reminders@example.invalid')
    monkeypatch.setenv('SMTP_STARTTLS', 'true')
    monkeypatch.setenv('SMTP_USE_SSL', 'false')
    monkeypatch.delenv('SMTP_USERNAME', raising=False)
    monkeypatch.delenv('SMTP_PASSWORD', raising=False)


def test_email_reminders_require_resources_consent_and_are_idempotent(monkeypatch):
    configure_test_email_delivery(monkeypatch)
    with TestClient(app) as client:
        csrf_token = sign_in(client)
        settings = client.get('/api/messaging/settings')
        assert settings.status_code == 200
        assert settings.json()['delivery_ready'] is True
        assert settings.json()['automation_enabled'] is False

        saved_settings = client.put(
            '/api/messaging/settings',
            headers={'X-Platform-CSRF': csrf_token},
            json={'automation_enabled': True, 'lead_hours': 24},
        )
        assert saved_settings.status_code == 200

        patient_id = add_patient(client, csrf_token, 'Synthetic Reminder Patient')
        category_id = add_category(client, csrf_token)
        appointment_day = (datetime.now(timezone.utc).date() + timedelta(days=3)).isoformat()
        event = client.post(
            '/api/events',
            headers={'X-Platform-CSRF': csrf_token},
            json=event_payload(
                patient_id,
                category_id,
                title='Synthetic appointment',
                notes='Synthetic private notes',
                local_date=appointment_day,
            ),
        )
        assert event.status_code == 201
        assert client.get('/api/messaging/deliveries').json() == []

        consent = client.put(
            f'/api/patients/{patient_id}/contact',
            headers={'X-Platform-CSRF': csrf_token},
            json={'email': 'synthetic.patient@example.invalid', 'email_consent': True},
        )
        assert consent.status_code == 200
        assert consent.json()['email_consent'] is True
        assert consent.json()['email_consent_at'] is not None

        queued = client.get('/api/messaging/deliveries')
        assert queued.status_code == 200
        assert len(queued.json()) == 1
        assert queued.json()[0]['status'] == 'queued'
        delivery_id = UUID(queued.json()[0]['id'])
        with SessionLocal() as db:
            delivery = db.get(MessageDelivery, delivery_id)
            assert delivery is not None
            delivery.scheduled_at = datetime.now(timezone.utc) - timedelta(minutes=1)
            db.commit()

        send_attempts = []
        monkeypatch.setattr(
            delivery_service,
            'send_appointment_reminder',
            lambda delivery, patient, scheduled_event: send_attempts.append(delivery.id),
        )
        with SessionLocal() as db:
            assert delivery_service.process_due_messages(db) == 1
        with SessionLocal() as db:
            delivery = db.get(MessageDelivery, delivery_id)
            assert delivery is not None
            assert delivery.status == 'sent'
            assert delivery.recipient_address is None

        with SessionLocal() as db:
            assert delivery_service.process_due_messages(db) == 0
        assert send_attempts == [delivery_id]


def test_email_automation_cannot_be_enabled_without_backend_delivery_resources(monkeypatch):
    monkeypatch.setenv('MESSAGE_DELIVERY_ENABLED', 'false')
    for key in ('SMTP_HOST', 'SMTP_FROM_EMAIL', 'SMTP_USERNAME', 'SMTP_PASSWORD'):
        monkeypatch.delenv(key, raising=False)

    with TestClient(app) as client:
        csrf_token = sign_in(client)
        settings = client.get('/api/messaging/settings')
        assert settings.status_code == 200
        assert settings.json()['delivery_ready'] is False
        assert 'SMTP_HOST' in settings.json()['resources_needed']

        enabled = client.put(
            '/api/messaging/settings',
            headers={'X-Platform-CSRF': csrf_token},
            json={'automation_enabled': True, 'lead_hours': 24},
        )
        assert enabled.status_code == 409


def test_automated_email_uses_a_generic_timezone_aware_template(monkeypatch):
    configure_test_email_delivery(monkeypatch)
    sent_messages = []

    class FakeSmtp:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def starttls(self, **kwargs):
            return None

        def send_message(self, message):
            sent_messages.append(message)

    monkeypatch.setattr(delivery_service.smtplib, 'SMTP', FakeSmtp)
    patient = Patient(
        hospital_id=HOSPITAL_A,
        display_name='Synthetic Patient',
        email='synthetic.patient@example.invalid',
        email_consent=True,
    )
    event = ScheduledEvent(
        hospital_id=HOSPITAL_A,
        title='Sensitive procedure title',
        notes='Sensitive medication notes',
        time_zone='Africa/Lagos',
        starts_at=datetime(2027, 1, 2, 8, 0, tzinfo=timezone.utc),
    )
    delivery = MessageDelivery(id=UUID('00000000-0000-0000-0000-000000000001'))
    delivery_service.send_appointment_reminder(delivery, patient, event)

    assert len(sent_messages) == 1
    sent = sent_messages[0]
    body = sent.get_content()
    assert sent['Subject'] == 'Appointment reminder'
    assert 'Saturday, January 2, 2027' in body
    assert 'Africa/Lagos' in body
    assert 'Sensitive procedure title' not in body
    assert 'Sensitive medication notes' not in body


def test_hospitals_cannot_access_each_others_records():
    with TestClient(app) as hospital_a_client, TestClient(app) as hospital_b_client:
        csrf_a = sign_in(hospital_a_client, hospital_name='Synthetic Hospital A')
        csrf_b = sign_in(
            hospital_b_client,
            hospital_id=HOSPITAL_B,
            hospital_name='Synthetic Hospital B',
        )

        patient_id = add_patient(hospital_a_client, csrf_a, 'Synthetic Hospital A Patient')
        category_id = add_category(hospital_a_client, csrf_a)
        event_response = hospital_a_client.post(
            '/api/events',
            headers={'X-Platform-CSRF': csrf_a},
            json=event_payload(patient_id, category_id),
        )
        assert event_response.status_code == 201
        event_id = event_response.json()['id']

        assert hospital_b_client.get('/api/patients').json() == []
        assert hospital_b_client.get('/api/categories').json() == []
        assert hospital_b_client.get('/api/templates').json() == []
        assert hospital_b_client.get('/api/messaging/deliveries').json() == []
        assert hospital_b_client.put(
            f'/api/events/{event_id}',
            headers={'X-Platform-CSRF': csrf_b},
            json=event_payload(patient_id, category_id),
        ).status_code == 404
        assert hospital_b_client.delete(
            f'/api/events/{event_id}',
            headers={'X-Platform-CSRF': csrf_b},
        ).status_code == 404
        assert hospital_b_client.put(
            f'/api/patients/{patient_id}/contact',
            headers={'X-Platform-CSRF': csrf_b},
            json={'email': 'other-hospital@example.invalid', 'email_consent': True},
        ).status_code == 404

        with SessionLocal() as db:
            stored = db.get(ScheduledEvent, UUID(event_id))
            assert stored is not None
            assert stored.hospital_id == HOSPITAL_A
            assert stored.created_by_id is not None


def test_revoked_platform_session_is_rejected():
    with TestClient(app) as client:
        csrf_token = sign_in(client)
        assert client.get('/api/patients').status_code == 200

        token = client.cookies.get('remedage_platform_session')
        PRINCIPALS.pop(token, None)
        assert client.get('/api/patients').status_code == 401
        assert client.post(
            '/api/patients',
            json={'display_name': 'Synthetic'},
            headers={'X-Platform-CSRF': csrf_token},
        ).status_code == 401


def test_overlapping_assignments_are_rejected():
    with TestClient(app) as client:
        csrf_token = sign_in(client)
        patient_id = add_patient(client, csrf_token)
        category_id = add_category(client, csrf_token)
        base = {
            'notes': '',
            'kind': 'appointment',
            'category_id': category_id,
            'local_date': '2026-12-18',
            'time_zone': 'Africa/Lagos',
            'fold': 0,
            'duration_minutes': 60,
            'patient_ids': [patient_id],
        }
        first = client.post('/api/events', json={**base, 'title': 'First', 'local_time': '09:00'}, headers={'X-Platform-CSRF': csrf_token})
        second = client.post('/api/events', json={**base, 'title': 'Overlapping', 'local_time': '09:30'}, headers={'X-Platform-CSRF': csrf_token})
        assert first.status_code == 201
        assert second.status_code == 409


def test_dst_gap_and_repeated_wall_times_are_explicit():
    with pytest.raises(HTTPException) as gap:
        resolve_wall_time(date(2025, 3, 9), time(2, 30), 'America/New_York', 0)
    assert gap.value.status_code == 422

    with pytest.raises(HTTPException) as ambiguous:
        resolve_wall_time(date(2025, 11, 2), time(1, 30), 'America/New_York', None)
    assert ambiguous.value.status_code == 422

    earlier, earlier_fold = resolve_wall_time(date(2025, 11, 2), time(1, 30), 'America/New_York', 0)
    later, later_fold = resolve_wall_time(date(2025, 11, 2), time(1, 30), 'America/New_York', 1)
    assert later - earlier == timedelta(hours=1)
    assert (earlier_fold, later_fold) == (0, 1)


def test_service_api_does_not_expose_local_sign_in_or_workspace_endpoints():
    with TestClient(app) as client:
        assert client.get('/api/auth/google/config').status_code == 404
        assert client.post('/api/auth/login', json={'email': 'x@example.invalid', 'password': 'test'}).status_code == 404
        assert client.get('/api/auth/session').status_code == 404
        assert client.post('/api/auth/logout').status_code == 404
        assert client.get('/api/workspaces').status_code == 404
        assert client.get('/health').status_code == 200
