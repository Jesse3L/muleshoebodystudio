import { defineMiddleware } from 'astro:middleware';
import { currentStaff } from './lib/auth';
import { dbConfigured } from './lib/db';

export const onRequest = defineMiddleware(async (ctx, next) => {
  const p = ctx.url.pathname;
  const guarded = (p.startsWith('/studio') && !p.startsWith('/studio/login')) || p.startsWith('/api/studio');
  if (!guarded || ctx.isPrerendered) return next();
  const staff = dbConfigured() ? await currentStaff(ctx.cookies) : null;
  if (!staff) {
    if (p.startsWith('/api/')) return new Response(JSON.stringify({ error: 'Sign in again.' }), { status: 401, headers: { 'content-type': 'application/json' } });
    return ctx.redirect('/studio/login?next=' + encodeURIComponent(p));
  }
  ctx.locals.staff = staff;
  const res = await next();
  res.headers.set('cache-control', 'no-store');
  res.headers.set('x-robots-tag', 'noindex');
  return res;
});
