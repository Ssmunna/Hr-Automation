const parseCookies = (header = '') =>
  Object.fromEntries(
    header
      .split(';')
      .map((p) => p.trim().split('='))
      .filter(([k]) => k)
      .map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]),
  );

/** Fills req.ctx from the session cookie. No cookie or an invalid one leaves it unset; requireAuth rejects. */
export function session(auth, access, cookieName) {
  return async (req, _res, next) => {
    const found = await auth.resolveSession(parseCookies(req.headers.cookie)[cookieName]);
    if (found)
      req.ctx = {
        ...found,
        requestId: req.id,
        ip: req.ip,
        access: await access.load(found.userId),
      };
    next();
  };
}
