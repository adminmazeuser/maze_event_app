import path from 'path';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Enable standalone output for Docker deployment
  output: 'standalone',
  experimental: {
    serverActions: {
      bodySizeLimit: '10mb',
    },
  },
  // Transpile packages that need it
  transpilePackages: ['@yoctotta/chatbot', '@yoctotta/kaman-connector'],
  // Proxy to Marketplace (which proxies to Kaman Agent) to avoid CORS issues
  async rewrites() {
    const marketplaceUrl = process.env.KAMAN_API_URL || 'https://kaman.in';
    return [
      {
        // Proxy all /api/agent/* requests to Marketplace
        source: '/api/agent/:path*',
        destination: `${marketplaceUrl}/api/agent/:path*`,
      },
    ];
  },
  webpack: (config:any) => {
    // Resolve @yoctotta/chatbot to its dist/index.js directly
    // Use $ to match exact path, not subpaths like /dist/chatbot.css
    config.resolve.alias['@yoctotta/chatbot$'] = path.resolve(
      __dirname,
      'node_modules/@yoctotta/chatbot/dist/index.js'
    );
    return config;
  },
  turbopack: {},
};

module.exports = nextConfig;
