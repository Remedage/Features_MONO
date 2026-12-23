import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from routes.connectors import router as connectors_router
from routes.messaging import router as messaging_router
from routes.patients import router as patients_router
from routes.schedule import router as schedule_router
from settings import get_frontend_origins


is_production = os.getenv('APP_ENV', 'development').strip().lower() == 'production'
app = FastAPI(
    title='Remedage Care Scheduler API',
    docs_url=None if is_production else '/docs',
    redoc_url=None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_frontend_origins(),
    allow_credentials=True,
    allow_methods=['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allow_headers=['Content-Type', 'X-Platform-CSRF'],
)

app.include_router(connectors_router)
app.include_router(messaging_router)
app.include_router(patients_router)
app.include_router(schedule_router)


@app.get('/health', tags=['health'])
def health() -> dict[str, str]:
    return {'status': 'ok'}
