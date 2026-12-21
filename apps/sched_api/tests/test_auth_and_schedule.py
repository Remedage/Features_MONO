from datetime import date, datetime, time, timedelta, timezone
from uuid import UUID

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.engine import make_url

from auth import password_hash
from db import SessionLocal
from main import app
from models import (
    LoginSessionRecord,
    MessageDelivery,
    Patient,
    PatientExternalIdentifier,
    ReminderPreference,
    ScheduleCategory,
    ScheduleTemplate,
    ScheduledEvent,
    User,
    Workspace,
    WorkspaceInvitation,
    WorkspaceMembership,
    event_patients,
)
from messaging import delivery as delivery_service
from routes import auth as auth_routes
from scheduling import resolve_wall_time
from settings import get_database_url


TEST_DATABASE_NAME = 'remedage_scheduler_test'
TEST_PASSWORD = 'Test-only-passphrase-For-automated-checks!'


@pytest.fixture(autouse=True)
def clean_disposable_database():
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
        db.execute(delete(LoginSessionRecord))
        db.execute(delete(WorkspaceInvitation))
        db.execute(delete(WorkspaceMembership))
        db.execute(delete(Workspace))
        db.execute(delete(User))
        db.commit()


def create_user(email: str) -> UUID:
    with SessionLocal() as db:
        user = User(email=email, password_hash=password_hash.hash(TEST_PASSWORD), is_active=True, is_admin=True)
        db.add(user)
        db.commit()
        return user.id


def sign_in(client: TestClient, email: str) -> str:
    result = client.post('/api/auth/login', json={'email': email, 'password': TEST_PASSWORD})
    assert result.status_code == 200
    session_cookie = result.headers['set-cookie'].lower()
    assert 'httponly' in session_cookie
    assert 'samesite=lax' in session_cookie
    return result.json()['csrf_token']


def add_patient(client: TestClient, csrf_token: str, name: str = 'Synthetic Patient') -> str:
    response = client.post(
        '/api/patients',
        json={'display_name': name},
        headers={'X-CSRF-Token': csrf_token},
    )
    assert response.status_code == 201
    return response.json()['id']


def add_category(client: TestClient, csrf_token: str) -> str:
    response = client.post(
        '/api/categories',
        json={'name': 'Test visit', 'color': '#668877'},
        headers={'X-CSRF-Token': csrf_token},
    )
    assert response.status_code == 201
    return response.json()['id']


def test_schedule_routes_require_a_session_and_csrf():
    with TestClient(app) as client:
        assert client.get('/api/patients').status_code == 401
        assert client.post('/api/patients', json={'display_name': 'Synthetic'}).status_code == 401

        create_user('care@example.invalid')
        csrf_token = sign_in(client, 'care@example.invalid')
        assert client.get('/api/patients').status_code == 200
        assert client.post('/api/patients', json={'display_name': 'Synthetic'}).status_code == 403

        patient_id = add_patient(client, csrf_token)
        assert UUID(patient_id)


def test_patient_connector_import_is_authenticated_idempotent_and_owner_scoped():
    payload = {
        'source_id': 'local-ehr',
        'patients': [
            {'external_id': 'ehr-001', 'display_name': 'Synthetic Import Patient'},
            {'external_id': 'ehr-002', 'display_name': 'Synthetic Second Patient'},
        ],
    }
    with TestClient(app) as owner_client, TestClient(app) as other_client:
        assert owner_client.post('/api/connectors/patients/import', json=payload).status_code == 401
        create_user('connector-owner@example.invalid')
        create_user('connector-other@example.invalid')
        owner_csrf = sign_in(owner_client, 'connector-owner@example.invalid')
        other_csrf = sign_in(other_client, 'connector-other@example.invalid')

        missing_csrf = owner_client.post('/api/connectors/patients/import', json=payload)
        assert missing_csrf.status_code == 403

        first = owner_client.post(
            '/api/connectors/patients/import',
            json=payload,
            headers={'X-CSRF-Token': owner_csrf},
        )
        assert first.status_code == 200
        assert first.json()['created'] == 2
        assert first.json()['updated'] == 0
        first_patient_id = first.json()['patients'][0]['id']

        repeated_payload = {
            **payload,
            'patients': [
                {'external_id': 'ehr-001', 'display_name': 'Updated Synthetic Patient'},
                {'external_id': 'ehr-002', 'display_name': 'Synthetic Second Patient'},
            ],
        }
        repeated = owner_client.post(
            '/api/connectors/patients/import',
            json=repeated_payload,
            headers={'X-CSRF-Token': owner_csrf},
        )
        assert repeated.status_code == 200
        assert repeated.json()['created'] == 0
        assert repeated.json()['updated'] == 1
        assert repeated.json()['unchanged'] == 1
        assert repeated.json()['patients'][0]['id'] == first_patient_id

        separate_owner = other_client.post(
            '/api/connectors/patients/import',
            json=payload,
            headers={'X-CSRF-Token': other_csrf},
        )
        assert separate_owner.status_code == 200
        assert separate_owner.json()['created'] == 2
        assert {patient['display_name'] for patient in other_client.get('/api/patients').json()} == {
            'Synthetic Import Patient', 'Synthetic Second Patient',
        }


def test_fhir_patient_connector_imports_only_patient_identity_fields():
    with TestClient(app) as client:
        create_user('fhir-connector@example.invalid')
        csrf_token = sign_in(client, 'fhir-connector@example.invalid')
        response = client.post(
            '/api/connectors/patients/fhir',
            headers={'X-CSRF-Token': csrf_token},
            json={
                'source_id': 'clinic-fhir',
                'bundle': {
                    'resourceType': 'Bundle',
                    'type': 'searchset',
                    'entry': [
                        {
                            'resource': {
                                'resourceType': 'Patient',
                                'id': 'fhir-0001',
                                'identifier': [{'system': 'urn:clinic:mrn', 'value': '12345'}],
                                'name': [{'use': 'usual', 'given': ['Synthetic'], 'family': 'Patient'}],
                                'birthDate': '1980-01-01',
                            },
                        },
                        {'resource': {'resourceType': 'Observation', 'id': 'ignored'}},
                    ],
                },
            },
        )
        assert response.status_code == 200
        assert response.json()['created'] == 1
        assert response.json()['patients'][0]['display_name'] == 'Synthetic Patient'

        imported = client.get('/api/patients').json()
        assert len(imported) == 1
        assert set(imported[0]) == {
            'id', 'display_name', 'email', 'email_consent', 'email_consent_at',
        }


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
        create_user('reminders@example.invalid')
        csrf_token = sign_in(client, 'reminders@example.invalid')
        settings = client.get('/api/messaging/settings')
        assert settings.status_code == 200
        assert settings.json()['delivery_ready'] is True
        assert settings.json()['automation_enabled'] is False

        saved_settings = client.put(
            '/api/messaging/settings',
            headers={'X-CSRF-Token': csrf_token},
            json={'automation_enabled': True, 'lead_hours': 24},
        )
        assert saved_settings.status_code == 200

        patient_id = add_patient(client, csrf_token, 'Synthetic Reminder Patient')
        category_id = add_category(client, csrf_token)
        appointment_day = (datetime.now(timezone.utc).date() + timedelta(days=3)).isoformat()
        event = client.post(
            '/api/events',
            headers={'X-CSRF-Token': csrf_token},
            json={
                'title': 'Synthetic appointment',
                'notes': 'Synthetic private notes',
                'kind': 'appointment',
                'category_id': category_id,
                'local_date': appointment_day,
                'local_time': '09:00',
                'time_zone': 'Africa/Lagos',
                'fold': 0,
                'duration_minutes': 30,
                'patient_ids': [patient_id],
            },
        )
        assert event.status_code == 201
        assert client.get('/api/messaging/deliveries').json() == []

        consent = client.put(
            f'/api/patients/{patient_id}/contact',
            headers={'X-CSRF-Token': csrf_token},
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
        create_user('no-email-resources@example.invalid')
        csrf_token = sign_in(client, 'no-email-resources@example.invalid')
        settings = client.get('/api/messaging/settings')
        assert settings.status_code == 200
        assert settings.json()['delivery_ready'] is False
        assert 'SMTP_HOST' in settings.json()['resources_needed']

        enabled = client.put(
            '/api/messaging/settings',
            headers={'X-CSRF-Token': csrf_token},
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
        display_name='Synthetic Patient',
        email='synthetic.patient@example.invalid',
        email_consent=True,
    )
    event = ScheduledEvent(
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


def test_logout_revokes_the_server_side_session():
    with TestClient(app) as client:
        create_user('logout@example.invalid')
        original_csrf_token = sign_in(client, 'logout@example.invalid')
        refreshed = client.get('/api/auth/session')
        another_tab = client.get('/api/auth/session')
        assert refreshed.status_code == 200
        assert another_tab.status_code == 200
        csrf_token = refreshed.json()['csrf_token']
        assert csrf_token == original_csrf_token == another_tab.json()['csrf_token']

        logged_out = client.post('/api/auth/logout', headers={'X-CSRF-Token': csrf_token})
        assert logged_out.status_code == 200
        assert logged_out.json() == {'ok': True}
        assert client.get('/api/auth/session').status_code == 401


def test_records_are_scoped_to_the_authenticated_owner():
    with TestClient(app) as owner_client, TestClient(app) as other_client:
        create_user('owner@example.invalid')
        create_user('other@example.invalid')
        owner_csrf = sign_in(owner_client, 'owner@example.invalid')
        other_csrf = sign_in(other_client, 'other@example.invalid')

        patient_id = add_patient(owner_client, owner_csrf, 'Synthetic owner patient')
        category_id = add_category(owner_client, owner_csrf)
        event_response = owner_client.post(
            '/api/events',
            headers={'X-CSRF-Token': owner_csrf},
            json={
                'title': 'Synthetic review',
                'notes': '',
                'kind': 'appointment',
                'category_id': category_id,
                'local_date': '2026-12-18',
                'local_time': '09:00',
                'time_zone': 'Africa/Lagos',
                'fold': 0,
                'duration_minutes': 30,
                'patient_ids': [patient_id],
            },
        )
        assert event_response.status_code == 201
        event_id = event_response.json()['id']

        assert other_client.get('/api/patients').json() == []
        assert other_client.get('/api/categories').json() == []
        assert other_client.put(
            f'/api/events/{event_id}',
            headers={'X-CSRF-Token': other_csrf},
            json=event_response.json(),
        ).status_code == 404
        assert other_client.delete(
            f'/api/events/{event_id}',
            headers={'X-CSRF-Token': other_csrf},
        ).status_code == 404


def test_workspace_invitation_shares_calendar_and_optional_event_labels():
    with TestClient(app) as owner_client, TestClient(app) as member_client:
        create_user('workspace-owner@example.invalid')
        create_user('workspace-member@example.invalid')
        owner_csrf = sign_in(owner_client, 'workspace-owner@example.invalid')
        member_csrf = sign_in(member_client, 'workspace-member@example.invalid')

        owner_workspaces = owner_client.get('/api/workspaces').json()
        assert len(owner_workspaces) == 1
        workspace_id = owner_workspaces[0]['id']
        invitation_response = owner_client.post(
            '/api/workspaces/current/invitations',
            headers={'X-CSRF-Token': owner_csrf},
            json={'email': 'workspace-member@example.invalid'},
        )
        assert invitation_response.status_code == 201
        token = invitation_response.json()['token']

        accepted = member_client.post(
            '/api/workspace-invitations/accept-existing',
            headers={'X-CSRF-Token': member_csrf},
            json={'token': token},
        )
        assert accepted.status_code == 200
        assert accepted.json()['id'] == workspace_id
        assert member_client.post(
            '/api/workspace-invitations/accept-existing',
            headers={'X-CSRF-Token': member_csrf},
            json={'token': token},
        ).status_code == 404

        switched = member_client.put(
            '/api/auth/workspace',
            headers={'X-CSRF-Token': member_csrf},
            json={'workspace_id': workspace_id},
        )
        assert switched.status_code == 200
        member_csrf = switched.json()['csrf_token']
        member_workspaces = member_client.get('/api/workspaces').json()
        assert len(member_workspaces) == 2
        assert next(workspace for workspace in member_workspaces if workspace['id'] == workspace_id)['role'] == 'member'
        patient_id = add_patient(owner_client, owner_csrf, 'Shared Synthetic Patient')
        categoryless_event = member_client.post(
            '/api/events',
            headers={'X-CSRF-Token': member_csrf},
            json={
                'title': 'Shared one-off note',
                'notes': '',
                'kind': None,
                'category_id': None,
                'local_date': '2027-01-05',
                'local_time': '10:00',
                'time_zone': 'Africa/Lagos',
                'fold': 0,
                'duration_minutes': 30,
                'patient_ids': [patient_id],
            },
        )
        assert categoryless_event.status_code == 201
        assert categoryless_event.json()['kind'] is None
        assert categoryless_event.json()['category_id'] is None
        assert categoryless_event.json()['category'] is None
        assert len(member_client.get('/api/patients').json()) == 1
        owner_events = owner_client.get(
            '/api/events',
            params={'start_date': '2027-01-05', 'end_date': '2027-01-05', 'time_zone': 'Africa/Lagos'},
        ).json()
        assert owner_events[0]['id'] == categoryless_event.json()['id']

        member_rows = owner_client.get('/api/workspaces/current/members').json()
        member_id = next(member['id'] for member in member_rows if member['email'] == 'workspace-member@example.invalid')
        forbidden_invite = member_client.post(
            '/api/workspaces/current/invitations',
            headers={'X-CSRF-Token': member_csrf},
            json={'email': 'another-member@example.invalid'},
        )
        assert forbidden_invite.status_code == 403
        removed = owner_client.delete(
            f'/api/workspaces/current/members/{member_id}',
            headers={'X-CSRF-Token': owner_csrf},
        )
        assert removed.status_code == 204
        assert member_client.get('/api/patients').json() == []


def test_workspace_invitation_can_provision_a_new_account():
    with TestClient(app) as owner_client, TestClient(app) as invitee_client:
        create_user('workspace-creator@example.invalid')
        owner_csrf = sign_in(owner_client, 'workspace-creator@example.invalid')
        invitation_response = owner_client.post(
            '/api/workspaces/current/invitations',
            headers={'X-CSRF-Token': owner_csrf},
            json={'email': 'new-member@example.invalid'},
        )
        assert invitation_response.status_code == 201

        accepted = invitee_client.post(
            '/api/workspace-invitations/accept',
            json={
                'token': invitation_response.json()['token'],
                'password': 'New-member-test-password-Only-2026!',
            },
        )
        assert accepted.status_code == 200
        assert accepted.json()['user']['email'] == 'new-member@example.invalid'
        assert invitee_client.get('/api/auth/session').json()['workspace_id'] == accepted.json()['workspace_id']
        assert invitee_client.get('/api/workspaces').json()[0]['owner_email'] == 'workspace-creator@example.invalid'


def test_overlapping_assignments_are_rejected():
    with TestClient(app) as client:
        create_user('scheduler@example.invalid')
        csrf_token = sign_in(client, 'scheduler@example.invalid')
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
        first = client.post('/api/events', json={**base, 'title': 'First', 'local_time': '09:00'}, headers={'X-CSRF-Token': csrf_token})
        second = client.post('/api/events', json={**base, 'title': 'Overlapping', 'local_time': '09:30'}, headers={'X-CSRF-Token': csrf_token})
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


def configure_google_oauth(monkeypatch):
    monkeypatch.setenv('GOOGLE_AUTH', 'test-client.apps.googleusercontent.com')
    monkeypatch.delenv('GOOGLE_CLIENT_ID', raising=False)


def test_google_auth_config_exposes_only_the_public_client_id(monkeypatch):
    configure_google_oauth(monkeypatch)
    with TestClient(app) as client:
        response = client.get('/api/auth/google/config')
        assert response.status_code == 200
        assert response.json() == {'client_id': 'test-client.apps.googleusercontent.com'}


def test_google_sign_in_links_a_verified_google_subject_to_an_existing_account(monkeypatch):
    configure_google_oauth(monkeypatch)
    create_user('google@gmail.com')

    with TestClient(app, follow_redirects=False) as client:
        monkeypatch.setattr(
            auth_routes,
            'verify_google_id_token',
            lambda token, client_id: {
                'sub': 'google-subject-123',
                'email': 'google@gmail.com',
                'email_verified': True,
            },
        )
        client.cookies.set('g_csrf_token', 'google-csrf-token')
        callback = client.post(
            '/api/auth/google/login',
            data={'credential': 'verified-test-id-token', 'g_csrf_token': 'google-csrf-token'},
        )

        assert callback.status_code == 303
        assert callback.headers['location'] == 'http://localhost:5173/'
        session = client.get('/api/auth/session')
        assert session.status_code == 200
        assert session.json()['user']['email'] == 'google@gmail.com'
        assert 'httponly' in callback.headers['set-cookie'].lower()
        with SessionLocal() as db:
            user = db.scalar(select(User).where(User.email == 'google@gmail.com'))
            assert user is not None
            assert user.google_subject == 'google-subject-123'


def test_google_sign_in_checks_double_submit_csrf_and_rejects_unprovisioned_accounts(monkeypatch):
    configure_google_oauth(monkeypatch)
    with TestClient(app, follow_redirects=False) as client:
        monkeypatch.setattr(
            auth_routes,
            'verify_google_id_token',
            lambda token, client_id: {
                'sub': 'unprovisioned-google-subject',
                'email': 'unprovisioned@gmail.com',
                'email_verified': True,
            },
        )
        client.cookies.set('g_csrf_token', 'cookie-csrf-token')
        invalid_csrf = client.post(
            '/api/auth/google/login',
            data={'credential': 'verified-test-id-token', 'g_csrf_token': 'body-csrf-token'},
        )
        assert invalid_csrf.status_code == 303
        assert 'google_error=csrf_failed' in invalid_csrf.headers['location']

        callback = client.post(
            '/api/auth/google/login',
            data={'credential': 'verified-test-id-token', 'g_csrf_token': 'cookie-csrf-token'},
        )
        assert callback.status_code == 303
        assert 'google_error=account_not_authorized' in callback.headers['location']
        assert client.get('/api/auth/session').status_code == 401
