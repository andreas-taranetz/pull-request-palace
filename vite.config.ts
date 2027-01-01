import { defineConfig } from 'vitest/config';

// Browser-enforced version of the "no tracking, no third parties" constraint.
const contentSecurityPolicy = [
  "default-src 'self'",
  "img-src 'self' data:",
  // The only other host the app may talk to. This also keeps an access token from going elsewhere.
  "connect-src 'self' https://api.github.com",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

export default defineConfig({
  // Relative by default, so one build works under /pull-request-palace/ and on a custom domain.
  base: process.env.BASE_PATH ?? './',
  plugins: [
    {
      name: 'content-security-policy',
      apply: 'build',
      transformIndexHtml: () => [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy },
          injectTo: 'head-prepend',
        },
      ],
    },
  ],
  test: { include: ['tests/unit/**/*.test.ts'] },
});
