// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import sitemap from '@astrojs/sitemap';
import vercel from '@astrojs/vercel';

// Pages are prebuilt by default. Booking, the visit pages, the studio dashboard
// and the API opt out with `export const prerender = false`.
export default defineConfig({
  site: 'https://muleshoebodystudio.com',
  adapter: vercel(),
  // Keep noindexed pages out of the sitemap: the studio dashboard, visit pages and the
  // post-payment thank-you page (/pay/done/) all render <meta name="robots" content="noindex">.
  integrations: [sitemap({ filter: (p) => !p.includes('/studio') && !p.includes('/visit/') && !p.includes('/pay/') })],
  vite: { plugins: [tailwindcss()] },
});
