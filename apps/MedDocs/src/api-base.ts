const configuredApiBase = import.meta.env.VITE_API_BASE_URL?.trim()

export const API_BASE_URL = (configuredApiBase || "http://localhost:8000").replace(/\/+$/, "")

const configuredPlatformApi = import.meta.env.VITE_PLATFORM_API_URL?.trim()
export const PLATFORM_API_URL = (configuredPlatformApi || "http://127.0.0.1:8003").replace(/\/+$/, "")

export function portalLoginUrl() {
  return `${PLATFORM_API_URL}/auth/login?return_to=${encodeURIComponent(window.location.href)}`
}

let platformCsrfToken = ""

export function setPlatformCsrfToken(token: string) {
  platformCsrfToken = token
}

/** Send same-site portal cookies and the platform CSRF header to a feature API. */
export function platformFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const method = (init.method ?? "GET").toUpperCase()
  const headers = new Headers(init.headers)
  headers.delete("Authorization")
  if (!["GET", "HEAD", "OPTIONS"].includes(method) && platformCsrfToken) {
    headers.set("X-Platform-CSRF", platformCsrfToken)
  }
  return fetch(input, { ...init, headers, credentials: "include" })
}
