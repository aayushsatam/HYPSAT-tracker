import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
// Locally the API is a separate server. On Vercel it runs inside this app
// (see pages/api/[...path].js), so nothing is rewritten there.
const apiUrl = process.env.API_URL || 'http://127.0.0.1:4000';

export default {
  // The dev badge would cover the signed-in name in the sidebar.
  devIndicators: false,
  turbopack: { root },
  outputFileTracingRoot: root,
  // Server libraries are loaded from node_modules rather than bundled.
  serverExternalPackages: [
    'mongoose',
    'mongodb',
    'pdfkit',
    'nodemailer',
    'node-cron',
    'bcryptjs',
    'express',
    'helmet',
    '@anthropic-ai/sdk',
  ],
  async rewrites() {
    if (process.env.VERCEL) return [];
    return [{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }];
  },
  async redirects() {
    return [{ source: '/login', destination: '/', permanent: false }];
  },
};
