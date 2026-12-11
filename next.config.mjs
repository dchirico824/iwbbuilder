import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Salesforce access happens server-side only; nothing here should ever ship a token
  // to the browser, so no Salesforce env var is exposed via NEXT_PUBLIC_*.
  // Moved out of `experimental` in Next 15.5, which warns on every build otherwise.
  typedRoutes: true,
  // Pin the tracing root to this project. Next otherwise walks up looking for a lockfile
  // and can land outside the app — which decides what gets bundled into the Worker, so
  // guessing wrong is a deploy problem, not just a warning.
  outputFileTracingRoot: dirname(fileURLToPath(import.meta.url)),
}

export default nextConfig
