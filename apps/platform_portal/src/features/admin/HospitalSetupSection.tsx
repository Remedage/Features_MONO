import { useState, type FormEvent } from "react"
import { serviceNames } from "./constants"
import type { ServiceCode } from "../../types/platform"

interface HospitalSetupSectionProps {
  onCreate: (input: { name: string; slug: string; enabled_services: ServiceCode[] }) => Promise<boolean>
}

function createUrlSlug(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "")
}

export function HospitalSetupSection({ onCreate }: HospitalSetupSectionProps) {
  const [name, setName] = useState("")
  const [enabledServices, setEnabledServices] = useState<ServiceCode[]>([])
  const slug = createUrlSlug(name)

  const toggleService = (service: ServiceCode, checked: boolean) => {
    setEnabledServices((current) => checked
      ? [...new Set([...current, service])]
      : current.filter((item) => item !== service))
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!name.trim() || !slug || enabledServices.length === 0) return

    const created = await onCreate({
      name: name.trim(),
      slug,
      enabled_services: enabledServices,
    })
    if (created) {
      setName("")
      setEnabledServices([])
    }
  }

  return (
    <section className="card section">
      <div className="section-head">
        <div>
          <h2>Set up hospital services</h2>
          <p className="section-help">Add the hospital name and choose which services staff can be assigned to. The URL slug is generated from the name.</p>
        </div>
      </div>
      <form onSubmit={(event) => void submit(event)}>
        <div className="form-grid">
          <label>
            Hospital name
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={160} required />
          </label>
          <div className="slug-preview" aria-live="polite">
            <span>Generated URL slug</span>
            <code>{slug || "Enter a name using letters or numbers"}</code>
          </div>
        </div>

        <fieldset className="service-fieldset">
          <legend>Services to make available</legend>
          <div className="service-options">
            {(Object.entries(serviceNames) as Array<[ServiceCode, string]>).map(([code, serviceName]) => (
              <label className="service-option" key={code}>
                <input
                  type="checkbox"
                  checked={enabledServices.includes(code)}
                  onChange={(event) => toggleService(code, event.target.checked)}
                />
                <span>{serviceName}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <button className="button" type="submit" disabled={!name.trim() || !slug || enabledServices.length === 0}>
          Add hospital
        </button>
      </form>
    </section>
  )
}
