// The lckd.qa Worker. The website itself is static files (served straight from the assets);
// this script only answers the admin API under /api/admin/*.
//
//   POST /api/admin/login      the shared password sign in
//   GET  /api/admin/auth/options, /auth/google, /auth/google/callback   "Sign in with Google" (see routes/google.js)
//   GET  /api/admin/me         who is signed in
//   GET/POST /api/admin/coaches   the coach list (owner only)
//   GET/POST /api/admin/comments  coach notes about a student
//   GET/POST /api/admin/talks     "talked to" ticks on the Talk to these card
//   GET/POST /api/admin/loyalty   the loyalty card: rewards waiting, "we saved your spot", switching it on (routes/loyalty.js)
//   POST /api/admin/logout
//   GET  /api/admin/bookings   ?date=YYYY-MM-DD  (needs the login cookie)
//   GET  /api/admin/student    ?pid=...          one student's history (needs the login cookie)
//   GET  /api/admin/search     ?q=name or phone  find students (needs the login cookie)
//   POST /api/admin/ingest     snapshot from the G8TS collector (needs the ingest token)
//   /api/you/*                 LCKD Track, the members' web app at lckd.qa/you (routes/you.js)
//   /api/admin/track/*         LCKD Track, the coaches' side (routes/track.js)
//   GET  /api/admin/tv         first names + badges of the students booked in a class, for the studio TV picture (needs the ingest token)
//   GET  /api/admin/class-now  who is in the class that is on now, for the reception sheet's "Class slips" button (needs the reception-sheet key, routes/classnow.js)
//   GET/POST /api/admin/guide*  the staff training guide at lckd.qa/admin/guide: lessons, quizzes, who did it (routes/guide.js)

import { json } from './lib/auth.js';
import { onRequestPost as login } from './routes/login.js';
import { onRequestPost as logout } from './routes/logout.js';
import { onRequestGet as bookings } from './routes/bookings.js';
import { onRequest as ingest } from './routes/ingest.js';
import { onRequestGet as student } from './routes/student.js';
import { onRequestGet as search } from './routes/search.js';
import { onRequestOptions as authOptions, onRequestStart as googleStart, onRequestCallback as googleCallback } from './routes/google.js';
import { onRequestMe as me, onRequestGet as coachesGet, onRequestPost as coachesPost } from './routes/coaches.js';
import { onRequestGet as commentsGet, onRequestPost as commentsPost } from './routes/comments.js';
import { onRequestGet as talksGet, onRequestPost as talksPost } from './routes/talks.js';
import { onRequestGet as tv } from './routes/tv.js';
import { onRequestGet as classNow } from './routes/classnow.js';
import { onRequestGet as loyaltyGet, onRequestPost as loyaltyPost } from './routes/loyalty.js';
import { wrongAddressRedirect } from './lib/origin.js';
import { youRoute } from './routes/you.js';
import { trackRoute } from './routes/track.js';
import { guideRoute } from './routes/guide.js';

// true for a direct visit to a guide picture, however the address is spelled
function guidePicture(pathname) {
  let p = pathname;
  try { p = decodeURIComponent(pathname); } catch (e) { /* leave it as it came */ }
  return p.replace(/\\/g, '/').replace(/\/{2,}/g, '/').toLowerCase().startsWith('/admin/guide/img/');
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);

    // The admin has one address (https://lckd.qa/admin): anyone who arrives by http:// or the workers.dev address is sent there
    const wrong = wrongAddressRedirect(request, env);
    if (wrong) return wrong;

    // The pictures inside the staff guide are only handed out by the API, to signed-in staff (routes/guide.js).
    if (guidePicture(pathname)) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });

    // Anything that is not the admin API is the normal website: serve it untouched.
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request);

    const c = { request, env, waitUntil: (p) => ctx.waitUntil(p) };
    try {
      if (pathname.startsWith('/api/you/')) return await youRoute(c, pathname);
      if (pathname.startsWith('/api/admin/track/')) return await trackRoute(c, pathname);
      if (pathname === '/api/admin/guide' || pathname.startsWith('/api/admin/guide/')) return await guideRoute(c, pathname);
      if (pathname === '/api/admin/ingest') return await ingest(c);
      if (pathname === '/api/admin/login') return request.method === 'POST' ? await login(c) : json({ error: 'Method not allowed.' }, 405);
      if (pathname === '/api/admin/logout') return request.method === 'POST' ? await logout(c) : json({ error: 'Method not allowed.' }, 405);
      if (pathname === '/api/admin/bookings') return request.method === 'GET' ? await bookings(c) : json({ error: 'Method not allowed.' }, 405);
      if (pathname === '/api/admin/student') return request.method === 'GET' ? await student(c) : json({ error: 'Method not allowed.' }, 405);
      if (pathname === '/api/admin/search') return request.method === 'GET' ? await search(c) : json({ error: 'Method not allowed.' }, 405);
      if (pathname === '/api/admin/auth/options') return request.method === 'GET' ? authOptions(c) : json({ error: 'Method not allowed.' }, 405);
      if (pathname === '/api/admin/auth/google') return request.method === 'GET' ? await googleStart(c) : json({ error: 'Method not allowed.' }, 405);
      if (pathname === '/api/admin/auth/google/callback') return request.method === 'GET' ? await googleCallback(c) : json({ error: 'Method not allowed.' }, 405);
      if (pathname === '/api/admin/me') return request.method === 'GET' ? await me(c) : json({ error: 'Method not allowed.' }, 405);
      if (pathname === '/api/admin/comments') return request.method === 'GET' ? await commentsGet(c) : request.method === 'POST' ? await commentsPost(c) : json({ error: 'Method not allowed.' }, 405);
      if (pathname === '/api/admin/talks') return request.method === 'GET' ? await talksGet(c) : request.method === 'POST' ? await talksPost(c) : json({ error: 'Method not allowed.' }, 405);
      if (pathname === '/api/admin/tv') return request.method === 'GET' ? await tv(c) : json({ error: 'Method not allowed.' }, 405);
      if (pathname === '/api/admin/class-now') return request.method === 'GET' ? await classNow(c) : json({ error: 'Method not allowed.' }, 405);
      if (pathname === '/api/admin/loyalty') return request.method === 'GET' ? await loyaltyGet(c) : request.method === 'POST' ? await loyaltyPost(c) : json({ error: 'Method not allowed.' }, 405);
      if (pathname === '/api/admin/coaches') return request.method === 'GET' ? await coachesGet(c) : request.method === 'POST' ? await coachesPost(c) : json({ error: 'Method not allowed.' }, 405);
      return json({ error: 'Not found.' }, 404);
    } catch (e) {
      return json({ error: 'Something went wrong.' }, 500);
    }
  },
};
