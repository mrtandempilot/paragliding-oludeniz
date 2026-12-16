const createNextIntlPlugin = require('next-intl/plugin')

const withNextIntl = createNextIntlPlugin('./i18n/request.ts')

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Node-only mail libraries used by the Neslihan voice assistant (IMAP/SMTP)
  experimental: { serverComponentsExternalPackages: ['imapflow', 'mailparser'] },
  images: {
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 31536000,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: 'v3b.fal.media',
      },
    ],
  },
  async redirects() {
    return [
      {
        source: '/babadag-road-guide',
        destination: '/babadag-guide/babadag-road-guide',
        permanent: true,
      },
      {
        source: '/:locale(tr|de|ru|zh)/babadag-road-guide',
        destination: '/:locale/babadag-guide/babadag-road-guide',
        permanent: true,
      },
      {
        source: '/babadag-teleferik',
        destination: '/babadag-guide/babadag-teleferik',
        permanent: true,
      },
      {
        source: '/:locale(tr|de|ru|zh)/babadag-teleferik',
        destination: '/:locale/babadag-guide/babadag-teleferik',
        permanent: true,
      },
      // Duplicate-topic article merge: redirect the older, weaker version
      // ('tips-before-you-fly') into the newer, clean one ('tips-2026').
      {
        source: '/blog/best-paragliding-photos-oludeniz-tips-before-you-fly',
        destination: '/blog/best-paragliding-photos-oludeniz-tips-2026',
        permanent: true,
      },
      {
        source: '/:locale(tr|de|ru|zh)/blog/best-paragliding-photos-oludeniz-tips-before-you-fly',
        destination: '/:locale/blog/best-paragliding-photos-oludeniz-tips-2026',
        permanent: true,
      },
      // Keyword-cannibalization cleanup (SEO audit, Aug 2026): these pairs/
      // triple targeted the same primary keyword with near-duplicate H2
      // structure. Redirect the weaker/duplicate version into the stronger
      // canonical one instead of leaving both indexed.
      {
        source: '/blog/best-time-to-paraglide-oludeniz-2026',
        destination: '/blog/best-time-to-paraglide-in-oludeniz',
        permanent: true,
      },
      {
        source: '/:locale(tr|de|ru|zh)/blog/best-time-to-paraglide-oludeniz-2026',
        destination: '/:locale/blog/best-time-to-paraglide-in-oludeniz',
        permanent: true,
      },
      {
        source: '/blog/gopro-paragliding-oludeniz-videos-photos-2026',
        destination: '/blog/gopro-paragliding-oludeniz-video-photos-2026',
        permanent: true,
      },
      {
        source: '/:locale(tr|de|ru|zh)/blog/gopro-paragliding-oludeniz-videos-photos-2026',
        destination: '/:locale/blog/gopro-paragliding-oludeniz-video-photos-2026',
        permanent: true,
      },
      {
        source: '/blog/paragliding-weight-limit-oludeniz-2026-explained',
        destination: '/blog/paragliding-oludeniz-weight-limits-requirements-2026',
        permanent: true,
      },
      {
        source: '/:locale(tr|de|ru|zh)/blog/paragliding-weight-limit-oludeniz-2026-explained',
        destination: '/:locale/blog/paragliding-oludeniz-weight-limits-requirements-2026',
        permanent: true,
      },
      {
        source: '/blog/tandem-paragliding-oludeniz-complete-guide-2026',
        destination: '/blog/babadag-tandem-paragliding-complete-guide',
        permanent: true,
      },
      {
        source: '/:locale(tr|de|ru|zh)/blog/tandem-paragliding-oludeniz-complete-guide-2026',
        destination: '/:locale/blog/babadag-tandem-paragliding-complete-guide',
        permanent: true,
      },
      {
        source: '/blog/turkey-tandem-paragliding-flight-2026',
        destination: '/blog/babadag-tandem-paragliding-complete-guide',
        permanent: true,
      },
      {
        source: '/:locale(tr|de|ru|zh)/blog/turkey-tandem-paragliding-flight-2026',
        destination: '/:locale/blog/babadag-tandem-paragliding-complete-guide',
        permanent: true,
      },
    ]
  },
  async rewrites() {
    return [
      // Pages still point og:image / twitter:image at /opengraph-image and
      // /<section>/opengraph-image, but the dynamic image routes were removed
      // in Oct 2026 to save Vercel CPU. Without a real file these URLs fell
      // into the [locale] route and returned 500. Serve one static image
      // instead (no function call, no CPU).
      { source: '/opengraph-image', destination: '/images/og-default.jpg' },
      { source: '/:path*/opengraph-image', destination: '/images/og-default.jpg' },
    ]
  },
  async headers() {
    return [
      {
        // Admin PWA service worker lives at the root but only controls /admin/
        source: '/admin-sw.js',
        headers: [
          { key: 'Service-Worker-Allowed', value: '/admin/' },
          { key: 'Cache-Control', value: 'no-cache' },
        ],
      },
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-DNS-Prefetch-Control', value: 'on' },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
        ],
      },
    ]
  },
}

module.exports = withNextIntl(nextConfig)
