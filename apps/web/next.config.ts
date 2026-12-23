import type { NextConfig } from 'next'

// Next.js needs inline scripts, and eval while developing.
const scripts = `'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`
const securityHeaders = {
  // Load things only from this site, and never let another site show it in a frame.
  'Content-Security-Policy': [
    "default-src 'self'",
    `script-src ${scripts}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
}

const config: NextConfig = {
  poweredByHeader: false,
  // The API sends its own security headers.
  headers: async () => [
    { source: '/((?!api/).*)', headers: Object.entries(securityHeaders).map(([key, value]) => ({ key, value })) },
  ],
  // The browser only talks to this site, so the login cookie stays first-party.
  rewrites: async () => [{ source: '/api/:path*', destination: `${process.env.API_INTERNAL_URL}/:path*` }],
}

export default config
