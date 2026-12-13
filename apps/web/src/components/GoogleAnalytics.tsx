import { useEffect } from 'react'
import { useLocation } from 'react-router'

declare global {
  interface Window {
    dataLayer: unknown[]
    gtag?: (...args: unknown[]) => void
  }
}

/** GA4 measurement IDs look like G-XXXXXXXXXX. Anything else is ignored. */
export function isMeasurementId(value: string | undefined | null): value is string {
  return !!value && /^G-[A-Z0-9]+$/.test(value)
}

/**
 * Loads the GA4 tag once hydrated and sends a page_view on the first render and on
 * every client-side route change. Renders nothing and loads nothing without an ID.
 *
 * The script is added in an effect (not rendered into <head>) for the same reason as
 * AdSense in root.tsx: tags injected before hydration make the head mismatch.
 */
export default function GoogleAnalytics({ measurementId }: { measurementId: string | null }) {
  const location = useLocation()

  useEffect(() => {
    if (!measurementId || window.gtag) return
    window.dataLayer = window.dataLayer || []
    window.gtag = function gtag() {
      // gtag.js expects the Arguments object itself, not an array.
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer.push(arguments)
    }
    window.gtag('js', new Date())
    // Page views are sent manually below so client-side navigations are counted.
    window.gtag('config', measurementId, { send_page_view: false })

    const script = document.createElement('script')
    script.async = true
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`
    document.head.appendChild(script)
  }, [measurementId])

  useEffect(() => {
    if (!measurementId || !window.gtag) return
    window.gtag('event', 'page_view', {
      page_location: window.location.href,
      page_path: location.pathname + location.search,
      page_title: document.title,
    })
  }, [measurementId, location.pathname, location.search])

  return null
}
