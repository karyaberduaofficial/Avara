import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@avara/shared-types', '@avara/ui-tokens'],
  poweredByHeader: false,
  async rewrites() {
    const apiInternal = process.env.API_INTERNAL_URL?.replace(/\/$/, '');
    if (!apiInternal) return [];
    return [
      { source: '/api/v1/:path*', destination: `${apiInternal}/api/v1/:path*` },
      { source: '/healthz', destination: `${apiInternal}/healthz` },
      { source: '/ws/events', destination: `${apiInternal}/ws/events` },
      { source: '/ws/events/:path*', destination: `${apiInternal}/ws/events/:path*` },
    ];
  },
};

export default nextConfig;
