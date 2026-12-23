import type { NextConfig } from 'next'

const config: NextConfig = {
  // The browser only talks to this site, so the login cookie stays first-party.
  rewrites: async () => [{ source: '/api/:path*', destination: `${process.env.API_INTERNAL_URL}/:path*` }],
}

export default config
