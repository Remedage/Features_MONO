import os
import smtplib
import ssl
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import formataddr
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from models import MessageDelivery, Patient, ReminderPreference, ScheduledEvent
from settings import email_delivery_resources


MAX_ATTEMPTS = 3


def process_due_messages(db: Session, now: datetime | None = None, limit: int = 25) -> int:
    ready, _ = email_delivery_resources()
    if not ready:
        return 0

    current_time = now or datetime.now(timezone.utc)
    deliveries = db.scalars(
        select(MessageDelivery)
        .where(
            MessageDelivery.status == 'queued',
            MessageDelivery.scheduled_at <= current_time,
            MessageDelivery.channel == 'email',
        )
        .order_by(MessageDelivery.scheduled_at, MessageDelivery.id)
        .limit(limit)
        .with_for_update(skip_locked=True)
    ).all()

    processed = 0
    for delivery in deliveries:
        event = db.get(ScheduledEvent, delivery.event_id) if delivery.event_id else None
        patient = db.get(Patient, delivery.patient_id)
        preference = db.get(ReminderPreference, delivery.hospital_id)
        patient_is_assigned = bool(event and any(member.id == delivery.patient_id for member in event.patients))
        if (
            event is None
            or event.starts_at <= current_time
            or patient is None
            or not patient_is_assigned
            or preference is None
            or not preference.automation_enabled
            or not patient.email_consent
            or not patient.email
        ):
            delivery.status = 'cancelled'
            delivery.recipient_address = None
            delivery.last_error = None
            db.commit()
            processed += 1
            continue

        try:
            send_appointment_reminder(delivery, patient, event)
        except Exception:
            delivery.attempts += 1
            delivery.last_error = 'Email delivery failed.'
            if delivery.attempts >= MAX_ATTEMPTS:
                delivery.status = 'failed'
            else:
                delivery.scheduled_at = current_time + timedelta(minutes=5 * delivery.attempts)
            db.commit()
            processed += 1
            continue

        delivery.status = 'sent'
        delivery.sent_at = current_time
        delivery.recipient_address = None
        delivery.last_error = None
        db.commit()
        processed += 1
    return processed


def send_appointment_reminder(delivery: MessageDelivery, patient: Patient, event: ScheduledEvent) -> None:
    host = os.getenv('SMTP_HOST', '').strip()
    port = int(os.getenv('SMTP_PORT', '587'))
    sender = os.getenv('SMTP_FROM_EMAIL', '').strip()
    sender_name = os.getenv('SMTP_FROM_NAME', 'Care team').strip() or 'Care team'
    username = os.getenv('SMTP_USERNAME', '').strip()
    password = os.getenv('SMTP_PASSWORD', '').strip()
    use_ssl = os.getenv('SMTP_USE_SSL', '').strip().lower() in {'1', 'true', 'yes'}
    starttls = os.getenv('SMTP_STARTTLS', 'true').strip().lower() in {'1', 'true', 'yes'}

    local_start = event.starts_at.astimezone(ZoneInfo(event.time_zone))
    date_text = local_start.strftime('%A, %B %d, %Y').replace(' 0', ' ')
    time_text = local_start.strftime('%I:%M %p').lstrip('0')
    message = EmailMessage()
    message['Subject'] = 'Appointment reminder'
    message['From'] = formataddr((sender_name, sender))
    message['To'] = patient.email
    message_id_domain = os.getenv('SMTP_MESSAGE_ID_DOMAIN', sender.rsplit('@', 1)[-1]).strip()
    message['Message-ID'] = f'<reminder-{delivery.id}@{message_id_domain}>'
    message.set_content(
        'Hello,\n\n'
        f'This is a reminder of your upcoming appointment on {date_text} at {time_text} '
        f'({event.time_zone}). Please contact your care team if you need to make changes.\n\n'
        'Thank you.'
    )

    if use_ssl:
        connection = smtplib.SMTP_SSL(host, port, timeout=15, context=ssl.create_default_context())
    else:
        connection = smtplib.SMTP(host, port, timeout=15)
    with connection as client:
        if starttls and not use_ssl:
            client.starttls(context=ssl.create_default_context())
        if username:
            client.login(username, password)
        refused = client.send_message(message)
        if refused:
            raise smtplib.SMTPRecipientsRefused(refused)
