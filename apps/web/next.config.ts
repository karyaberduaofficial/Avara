import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@avara/shared-types', '@avara/ui-tokens'],
  poweredByHeader: false,
};

export default nextConfig;
