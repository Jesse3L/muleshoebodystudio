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
  integrations: [sitemap({ filter: (p) => !p.includes('/studio') && !p.includes('/visit/') })],
  vite: { plugins: [tailwindcss()] },
});
