import logging
import time

from db import SessionLocal
from messaging.delivery import process_due_messages
from settings import email_delivery_resources


logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s')
logger = logging.getLogger('message_worker')


def main() -> None:
    while True:
        try:
            ready, _ = email_delivery_resources()
            if ready:
                with SessionLocal() as db:
                    delivered = process_due_messages(db)
                    logger.info('Processed %d due reminders.', delivered)
            else:
                logger.info('Reminder delivery is paused; configure backend email resources before enabling it.')
        except Exception:
            logger.error('Reminder worker iteration failed.')
        time.sleep(30)


if __name__ == '__main__':
    main()
