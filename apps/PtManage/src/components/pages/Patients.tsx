import { useEffect, useRef, useState, type FormEvent } from "react"
import { Camera, ChevronRight, FileImage, Search, UserPlus, X } from "lucide-react"
import { Link, useSearchParams } from "react-router"
import { api, type Patient, type PatientInput } from "@/api"
import { useAuth } from "@/components/AuthContext"

const inputClass = "w-full rounded-lg border border-input bg-background px-3.5 py-2.5 text-sm text-foreground shadow-sm outline-none transition focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
const secondaryButtonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-border bg-background px-3.5 py-2 text-sm font-semibold text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-wait disabled:opacity-60"
const primaryButtonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60"

/** Shows searchable patient records and the reception intake workflow. */
export function Patients() {
  const [searchParams] = useSearchParams()
  const { user } = useAuth()
  const canWrite = user?.can_write ?? false
  const [patients, setPatients] = useState<Patient[]>([])
  const [query, setQuery] = useState("")
  const [creating, setCreating] = useState(() => canWrite && searchParams.get("create") === "true")
  const [error, setError] = useState("")
  const [loadingPatients, setLoadingPatients] = useState(true)
  const [busy, setBusy] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [scanMessage, setScanMessage] = useState("")
  const [cameraOpen, setCameraOpen] = useState(false)
  const [cameraActive, setCameraActive] = useState(false)
  const [cameraError, setCameraError] = useState("")
  const formRef = useRef<HTMLFormElement>(null)
  const scanInputRef = useRef<HTMLInputElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const cameraStreamRef = useRef<MediaStream | null>(null)

  /** Loads or searches the patient list and exposes a useful loading state. */
  async function loadPatients(search = query) {
    setLoadingPatients(true)
    setError("")
    try {
      setPatients(await api.patients(search))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load patients")
    } finally {
      setLoadingPatients(false)
    }
  }

  useEffect(() => {
    let active = true
    api.patients()
      .then(records => { if (active) setPatients(records) })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : "Could not load patients") })
      .finally(() => { if (active) setLoadingPatients(false) })
    return () => { active = false }
  }, [])

  /** Creates a patient from the reviewed intake form and refreshes the list. */
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError("")
    const form = new FormData(event.currentTarget)
    const values = Object.fromEntries(Array.from(form.entries()).filter(([, value]) => value !== "")) as Record<string, FormDataEntryValue>
    const { reception_notes, ...data } = values
    try {
      const patient = await api.createPatient(data as unknown as PatientInput)
      if (reception_notes) {
        await api.updateWorkflow(patient.id, { reception_notes: String(reception_notes) })
      }
      closeCamera()
      setCreating(false)
      setQuery("")
      setScanMessage("")
      await loadPatients("")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create patient")
    } finally {
      setBusy(false)
    }
  }

  /** Prefills supported fields from an uploaded or camera-captured image. */
  async function scanDocument(file?: File) {
    if (!file) return
    setScanning(true)
    setError("")
    setCameraError("")
    setScanMessage("")
    try {
      const { fields } = await api.scanIntakeDocument(file)
      let filledCount = 0
      for (const [name, value] of Object.entries(fields)) {
        if (typeof value !== "string" || !value) continue
        const control = formRef.current?.elements.namedItem(name)
        if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) {
          control.value = value
          filledCount += 1
        }
      }
      setScanMessage(filledCount
        ? `Review the ${filledCount} suggested field${filledCount === 1 ? "" : "s"} before saving.`
        : "No labeled patient details were detected. Try a clearer scan or enter the details manually.")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read the scanned document")
    } finally {
      setScanning(false)
      if (scanInputRef.current) scanInputRef.current.value = ""
    }
  }

  /** Requests the camera only after staff choose to start camera scanning. */
  function openCamera() {
    setCameraError("")
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera scanning is unavailable in this browser. Choose an image file instead.")
      return
    }
    setCameraOpen(true)
  }

  /** Stops all camera tracks when staff close the preview or capture a frame. */
  function closeCamera() {
    const stream = cameraStreamRef.current
    if (stream) {
      stream.getTracks().forEach(track => track.stop())
      cameraStreamRef.current = null
    }
    setCameraActive(false)
    setCameraOpen(false)
  }

  useEffect(() => {
    if (!cameraOpen) return
    let cancelled = false

    async function startCamera() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" } },
        })
        if (cancelled) {
          stream.getTracks().forEach(track => track.stop())
          return
        }
        cameraStreamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play()
        }
        if (!cancelled) setCameraActive(true)
      } catch (cause) {
        if (cancelled) return
        setCameraOpen(false)
        setCameraActive(false)
        setCameraError(cause instanceof Error && cause.name === "NotAllowedError"
          ? "Camera access was blocked. Allow camera access in your browser, then try again."
          : "Could not start the camera. Check that a camera is connected and available.")
      }
    }

    void startCamera()
    return () => {
      cancelled = true
      const stream = cameraStreamRef.current
      if (stream) {
        stream.getTracks().forEach(track => track.stop())
        cameraStreamRef.current = null
      }
    }
  }, [cameraOpen])

  /** Captures a scaled JPEG frame and sends it through the document scan flow. */
  function captureCameraFrame() {
    const video = videoRef.current
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setCameraError("The camera preview is not ready yet. Wait a moment and try again.")
      return
    }

    const maxDimension = 1920
    const scale = Math.min(1, maxDimension / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement("canvas")
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    const context = canvas.getContext("2d")
    if (!context) {
      setCameraError("Could not capture the camera image. Try choosing an image file instead.")
      return
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    canvas.toBlob(blob => {
      if (!blob) {
        setCameraError("Could not create an image from the camera. Try again or choose an image file.")
        return
      }
      const file = new File([blob], `camera-scan-${Date.now()}.jpg`, { type: "image/jpeg" })
      closeCamera()
      void scanDocument(file)
    }, "image/jpeg", 0.88)
  }

  /** Opens or closes the new-patient form and releases any active camera. */
  function toggleIntakeForm() {
    if (creating) closeCamera()
    setCreating(value => !value)
    setScanMessage("")
    setCameraError("")
  }

  return (
    <div className="space-y-8 pb-8">
      <header className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-primary">Client care</p>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">Patients</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Search patient records or start a reception intake.</p>
        </div>
        {canWrite && <button type="button" disabled={busy || scanning} className={primaryButtonClass} onClick={toggleIntakeForm}>
          {creating ? <X aria-hidden="true" size={17} /> : <UserPlus aria-hidden="true" size={17} />}
          {creating ? "Close intake" : "New patient"}
        </button>}
      </header>

      {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>}

      {creating && (
        <form ref={formRef} onSubmit={submit} className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">Reception</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight">New patient intake</h2>
            <p className="mt-1 text-sm text-muted-foreground">Add the available details below. Fields marked with * are required.</p>
          </div>

          <section aria-labelledby="scan-heading" className="rounded-xl border border-border bg-muted/30 p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><FileImage aria-hidden="true" size={19} /></span>
              <div className="min-w-0 flex-1">
                <h3 id="scan-heading" className="font-semibold">Fill from a scanned document</h3>
                <p className="mt-1 text-sm leading-5 text-muted-foreground">Use a camera or choose a JPEG, PNG, or WebP image up to 12 MB. Review suggestions before saving.</p>
              </div>
            </div>
            <input ref={scanInputRef} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose a scanned patient document" onChange={event => void scanDocument(event.currentTarget.files?.[0])} />
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" disabled={scanning} className={secondaryButtonClass} onClick={() => scanInputRef.current?.click()}>
                <FileImage aria-hidden="true" size={16} />
                Choose image
              </button>
              <button type="button" disabled={scanning || cameraOpen} className={secondaryButtonClass} onClick={openCamera}>
                <Camera aria-hidden="true" size={16} />
                Use camera
              </button>
            </div>

            {cameraOpen && (
              <div className="mt-4 overflow-hidden rounded-xl border border-border bg-slate-950">
                <video ref={videoRef} className="max-h-[min(60vh,32rem)] w-full bg-black object-contain" autoPlay playsInline muted aria-label="Live camera preview" />
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-card px-3 py-3 sm:px-4">
                  <p className="text-sm text-muted-foreground" role="status">{cameraActive ? "Position the document inside the frame." : "Starting camera..."}</p>
                  <div className="flex gap-2">
                    <button type="button" disabled={!cameraActive || scanning} className={primaryButtonClass} onClick={captureCameraFrame}>Capture and read</button>
                    <button type="button" className={secondaryButtonClass} onClick={closeCamera}>Stop camera</button>
                  </div>
                </div>
              </div>
            )}
            {cameraError && <p role="alert" className="mt-3 text-sm text-destructive">{cameraError}</p>}
            {scanning && <p role="status" className="mt-3 text-sm text-muted-foreground">Reading scan and filling suggested details...</p>}
            {scanMessage && <p role="status" className="mt-3 text-sm font-medium text-primary">{scanMessage}</p>}
          </section>

          <fieldset className="space-y-4">
            <legend className="mb-1 text-base font-semibold">Patient details</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-sm font-medium">First name *<input className={inputClass} name="first_name" autoComplete="given-name" maxLength={80} required /></label>
              <label className="space-y-1.5 text-sm font-medium">Last name *<input className={inputClass} name="last_name" autoComplete="family-name" maxLength={80} required /></label>
              <label className="space-y-1.5 text-sm font-medium">Date of birth<input className={inputClass} name="date_of_birth" type="date" /></label>
              <label className="space-y-1.5 text-sm font-medium">Phone<input className={inputClass} name="phone" type="tel" autoComplete="tel" maxLength={40} /></label>
              <label className="space-y-1.5 text-sm font-medium">Email<input className={inputClass} name="email" type="email" autoComplete="email" maxLength={254} /></label>
              <label className="space-y-1.5 text-sm font-medium">Emergency contact<input className={inputClass} name="emergency_contact" maxLength={200} /></label>
              <label className="space-y-1.5 text-sm font-medium sm:col-span-2">Address<textarea className={inputClass} name="address" rows={2} maxLength={500} autoComplete="street-address" /></label>
            </div>
          </fieldset>

          <fieldset className="space-y-4 border-t border-border pt-5">
            <legend className="mb-1 text-base font-semibold">Visit and health details</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-sm font-medium sm:col-span-2">Reason for visit<textarea className={inputClass} name="reason_for_visit" rows={2} maxLength={2000} /></label>
              <label className="space-y-1.5 text-sm font-medium">Medical history<textarea className={inputClass} name="medical_history" rows={3} maxLength={10000} /></label>
              <label className="space-y-1.5 text-sm font-medium">Allergies<textarea className={inputClass} name="allergies" rows={3} maxLength={5000} /></label>
              <label className="space-y-1.5 text-sm font-medium sm:col-span-2">Reception notes<textarea className={inputClass} name="reception_notes" rows={2} /></label>
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-5">
            <button type="button" disabled={busy || scanning} className={secondaryButtonClass} onClick={toggleIntakeForm}>Cancel</button>
            <button disabled={busy || scanning} className={primaryButtonClass}>{busy ? "Saving patient..." : "Create patient record"}</button>
          </div>
        </form>
      )}

      <section aria-labelledby="patient-records-heading" className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="patient-records-heading" className="text-xl font-semibold tracking-tight">Patient records</h2>
            <p className="mt-1 text-sm text-muted-foreground">Search by name, phone, email, or patient ID.</p>
          </div>
          {!loadingPatients && <span className="rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-secondary-foreground">{patients.length} shown</span>}
        </div>
        <form role="search" className="flex flex-col gap-2 sm:flex-row" onSubmit={event => { event.preventDefault(); void loadPatients() }}>
          <label className="relative min-w-0 flex-1">
            <Search aria-hidden="true" size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input className={`${inputClass} pl-9`} aria-label="Search patient records" placeholder="Name, phone, email, or ID" value={query} onChange={event => setQuery(event.target.value)} />
          </label>
          <button type="submit" disabled={loadingPatients} className={secondaryButtonClass}>{loadingPatients ? "Searching..." : "Search records"}</button>
        </form>

        {loadingPatients ? (
          <p className="rounded-xl bg-muted/40 px-4 py-8 text-center text-sm text-muted-foreground" role="status">Loading patient records...</p>
        ) : patients.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center">
            <p className="font-medium">No patient records found</p>
            <p className="mt-1 text-sm text-muted-foreground">Try a different search or create a new patient record.</p>
          </div>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
            {patients.map(patient => (
              <li key={patient.id}>
                <Link to={`/patients/${patient.id}`} className="group flex flex-wrap items-center justify-between gap-3 px-4 py-4 transition hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground">{patient.first_name} {patient.last_name}</p>
                    <p className="mt-1 truncate text-sm text-muted-foreground">{patient.phone || patient.email || "No contact details"}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="rounded-full bg-secondary px-3 py-1 text-xs font-semibold capitalize text-secondary-foreground">{patient.workflow_stage.replace("_", " ")}</span>
                    <ChevronRight aria-hidden="true" size={17} className="text-muted-foreground transition group-hover:translate-x-0.5" />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
