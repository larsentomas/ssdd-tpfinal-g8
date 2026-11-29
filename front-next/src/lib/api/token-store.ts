const KEY = "g8.accessToken";
const EXP = "g8.accessToken.exp";
const ok = () => typeof window !== "undefined";
export const tokenStore = {
  get(): string | null {
    if (!ok()) return null;
    const exp = Number(localStorage.getItem(EXP) ?? 0);
    if (exp && Date.now() > exp) { this.clear(); return null; }
    return localStorage.getItem(KEY);
  },
  set(token: string, expiresInS: number) {
    if (!ok()) return;
    localStorage.setItem(KEY, token);
    localStorage.setItem(EXP, String(Date.now() + expiresInS * 1000));
  },
  clear() { if (ok()) { localStorage.removeItem(KEY); localStorage.removeItem(EXP); } },
};
