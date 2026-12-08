/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Salesforce access happens server-side only; nothing here should ever ship a token
  // to the browser, so no Salesforce env var is exposed via NEXT_PUBLIC_*.
  experimental: {
    typedRoutes: true,
  },
}

export default nextConfig
