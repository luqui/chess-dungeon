// Signing in with another company's account, by the authorization code flow of OpenID Connect.
const base64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
const encoded = value => base64url(new TextEncoder().encode(JSON.stringify(value)))
const decoded = part => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))))

// Apple takes a signed statement in place of a secret. The key is the text of the .p8 file that it gives out.
export async function appleSecret({ APPLE_CLIENT_ID, APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_KEY }, now) {
  const der = Uint8Array.from(atob(APPLE_KEY.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const seconds = Math.floor(now / 1000)
  const text = `${encoded({ alg: 'ES256', kid: APPLE_KEY_ID })}.${encoded({
    iss: APPLE_TEAM_ID, iat: seconds, exp: seconds + 300, aud: 'https://appleid.apple.com', sub: APPLE_CLIENT_ID,
  })}`
  return `${text}.${base64url(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(text)))}`
}

// Those that the server has the keys for.
export function providersIn(env) {
  const all = {
    google: env.GOOGLE_CLIENT_ID && {
      issuer: 'https://accounts.google.com', authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token',
      client: env.GOOGLE_CLIENT_ID, secret: async () => env.GOOGLE_CLIENT_SECRET, scope: 'openid email', more: { prompt: 'select_account' },
    },
    // Apple only answers by a redirect if no more is asked for than who it is.
    apple: env.APPLE_CLIENT_ID && {
      issuer: 'https://appleid.apple.com', authorize: 'https://appleid.apple.com/auth/authorize', token: 'https://appleid.apple.com/auth/token',
      client: env.APPLE_CLIENT_ID, secret: now => appleSecret(env, now), scope: '', more: {},
    },
  }
  return Object.fromEntries(Object.entries(all).filter(([, provider]) => provider))
}

export function askToSignIn({ authorize, client, scope, more }, { state, back }) {
  const query = new URLSearchParams({ client_id: client, redirect_uri: back, response_type: 'code', state, ...(scope && { scope }), ...more })
  return `${authorize}?${query}`
}

// Who a code stands for, as { id, email }. The token needs no check of its signature, as it comes
// straight from the provider.
export async function whoIs(name, provider, { code, back, fetch, now }) {
  const response = await fetch(provider.token, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: provider.client, client_secret: await provider.secret(now), redirect_uri: back, grant_type: 'authorization_code' }).toString(),
  })
  if (!response.ok) throw new Error(`${name} refused a code: ${response.status}`)
  const { aud, iss, sub, exp, email } = decoded((await response.json()).id_token.split('.')[1])
  const isMeant = aud === provider.client && [iss, `https://${iss}`].includes(provider.issuer) && sub && exp * 1000 > now
  if (!isMeant) throw new Error(`${name} gave a token that is not for this game`)
  return { id: `${name}:${sub}`, email: email ?? '' }
}
