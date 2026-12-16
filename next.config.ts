/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
   devIndicators: false,
  // Enable standalone output for Docker deployment
  output: 'standalone',
  experimental: {
    serverActions: {
      bodySizeLimit: '10mb',
    },
  },
  transpilePackages: ['@yoctotta/kaman-connector'],
  // Proxy to Marketplace (which proxies to Kaman Agent) to avoid CORS issues
  async rewrites() {
    const marketplaceUrl = process.env.KAMAN_API_URL || 'https://app32.kaman.ai';
    return [
      {
        // Proxy all /api/agent/* requests to Marketplace
        source: '/api/agent/:path*',
        destination: `${marketplaceUrl}/api/agent/:path*`,
      },
    ];
  },
  turbopack: {},
};

module.exports = nextConfig;
