from fastapi import HTTPException, status

from schema import PatientImportItem


MAX_PATIENTS_PER_IMPORT = 500


def fhir_bundle_to_patients(bundle: dict) -> list[PatientImportItem]:
    """Convert a FHIR R4 Bundle into the scheduler's minimal patient shape."""
    if bundle.get('resourceType') != 'Bundle':
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail='Expected a FHIR R4 Bundle.')

    entries = bundle.get('entry')
    if not isinstance(entries, list):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail='FHIR Bundle entries are required.')

    patients: list[PatientImportItem] = []
    for entry in entries:
        resource = entry.get('resource') if isinstance(entry, dict) else None
        if not isinstance(resource, dict) or resource.get('resourceType') != 'Patient':
            continue

        external_id = _fhir_patient_identifier(resource)
        display_name = _fhir_patient_name(resource)
        if not external_id or not display_name:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail='Each FHIR Patient needs a stable identifier and a displayable name.',
            )
        try:
            patients.append(PatientImportItem(external_id=external_id, display_name=display_name))
        except ValueError as error:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail='A FHIR Patient contains an invalid identifier or name.',
            ) from error

        if len(patients) > MAX_PATIENTS_PER_IMPORT:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f'An import can contain at most {MAX_PATIENTS_PER_IMPORT} patients.',
            )

    if not patients:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail='The FHIR Bundle contains no patients.')

    external_ids = [patient.external_id for patient in patients]
    if len(set(external_ids)) != len(external_ids):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail='Each FHIR Patient must have a distinct identifier within the Bundle.',
        )
    return patients


def _fhir_patient_identifier(resource: dict) -> str | None:
    identifiers = resource.get('identifier')
    if isinstance(identifiers, list):
        for identifier in identifiers:
            if not isinstance(identifier, dict):
                continue
            value = identifier.get('value')
            if not isinstance(value, str) or not value.strip():
                continue
            system = identifier.get('system')
            if isinstance(system, str) and system.strip():
                return f'{system.strip()}|{value.strip()}'
            return value.strip()

    resource_id = resource.get('id')
    return resource_id.strip() if isinstance(resource_id, str) and resource_id.strip() else None


def _fhir_patient_name(resource: dict) -> str | None:
    names = resource.get('name')
    if not isinstance(names, list):
        return None

    ordered_names = sorted(
        (name for name in names if isinstance(name, dict)),
        key=lambda name: name.get('use') != 'usual',
    )
    for name in ordered_names:
        text = name.get('text')
        if isinstance(text, str) and text.strip():
            return text.strip()

        components: list[str] = []
        given = name.get('given')
        if isinstance(given, list):
            components.extend(value.strip() for value in given if isinstance(value, str) and value.strip())
        family = name.get('family')
        if isinstance(family, str) and family.strip():
            components.append(family.strip())
        if components:
            return ' '.join(components)
    return None
