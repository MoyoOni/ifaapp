/**
 * Website session transport for this release.
 *
 * false (this release): the website keeps the Bearer-token model production has
 * always used — access/refresh tokens in localStorage, `Authorization: Bearer`
 * on every request, refresh with the stored refresh token. No legacy-session
 * migration runs, no cookie refresh, and the website never sends
 * `X-Auth-Transport`, so the backend's cookie code is never activated.
 *
 * true: httpOnly cookie sessions + the one-time localStorage → cookie migration
 * (token-store.ts / api.ts). DEFERRED to a dedicated project — it needs
 * cross-tab coordination, server-side session binding, exact-session
 * reconciliation and a protocol version gate before it is safe to ship (see
 * ILUASE_V1_BACKLOG.md). Do not flip this without that work. Only tests set it
 * to true (by mocking this module).
 *
 * Native apps are unaffected either way: they always use Bearer tokens kept in
 * the Keychain / Android Keystore.
 */
export const WEB_COOKIE_SESSIONS = false;
