// Bearer-token check for the routes that are called by a program on the owner's computer (not by a signed-in coach):
// the sync add-on (ingest) and the studio TV picture maker (tv). Both use INGEST_TOKEN.

export async function sameToken(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  const ax = new Uint8Array(x), by = new Uint8Array(y);
  let d = 0;
  for (let i = 0; i < ax.length; i++) d |= ax[i] ^ by[i];
  return d === 0;
}

// true when the request carries "Authorization: Bearer <INGEST_TOKEN>". A wrong token waits half a second before
// answering, so guessing is slow.
export async function ingestTokenOk(request, env) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (token && (await sameToken(token, String(env.INGEST_TOKEN)))) return true;
  await new Promise((r) => setTimeout(r, 500));
  return false;
}
