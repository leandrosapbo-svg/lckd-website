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

// A second, narrower key made FROM the ingest token: HMAC-SHA256(INGEST_TOKEN, 'lckd-<purpose>:v1') in hex. It opens only the
// route that asks for that purpose, can be handed to a script that others can read (the reception sheet), and cannot be turned
// back into INGEST_TOKEN. To cancel one: change the ':v1' below (and the copy in the script), or change INGEST_TOKEN.
export async function derivedToken(env, purpose) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(String(env.INGEST_TOKEN)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode('lckd-' + purpose + ':v1')));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
}

// true when the request carries "Authorization: Bearer <derivedToken(env, purpose)>" (slow answer on a wrong one, like below)
export async function derivedTokenOk(request, env, purpose) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (token && (await sameToken(token, await derivedToken(env, purpose)))) return true;
  await new Promise((r) => setTimeout(r, 500));
  return false;
}

// true when the request carries "Authorization: Bearer <INGEST_TOKEN>". A wrong token waits half a second before
// answering, so guessing is slow.
export async function ingestTokenOk(request, env) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (token && (await sameToken(token, String(env.INGEST_TOKEN)))) return true;
  await new Promise((r) => setTimeout(r, 500));
  return false;
}
