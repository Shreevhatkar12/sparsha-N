// Matches the "Animator / Staff / Field Supervisor name" typed in a Kobo or
// Google form against the app's Users (by full name). Tolerant of spelling
// case, extra spaces, initials order and a missing middle name.

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const tokens = (s: string) => norm(s).split(' ').filter((t) => t.length > 0);

function lev(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

export type MatchUser = { id: string; fullName: string };

export function matchAnimator(rawName: string, users: MatchUser[]): MatchUser | null {
  const name = norm(rawName || '');
  if (!name) return null;
  const nt = tokens(name);

  // 1) exact (after normalising)
  const exact = users.filter((u) => norm(u.fullName) === name);
  if (exact.length === 1) return exact[0];

  // 2) same set of words in any order ("Paul Ruby" == "Ruby Paul")
  const key = [...nt].sort().join(' ');
  const sameSet = users.filter((u) => [...tokens(u.fullName)].sort().join(' ') === key);
  if (sameSet.length === 1) return sameSet[0];

  // 3) first word + last word both match (middle name missing / extra)
  if (nt.length >= 2) {
    const first = nt[0];
    const last = nt[nt.length - 1];
    const fl = users.filter((u) => {
      const ut = tokens(u.fullName);
      return ut.length >= 2 && ut[0] === first && ut[ut.length - 1] === last;
    });
    if (fl.length === 1) return fl[0];
    // 4) the typed words are all inside the user's name (or vice versa)
    const sub = users.filter((u) => {
      const ut = tokens(u.fullName);
      return nt.every((t) => ut.includes(t)) || ut.every((t) => nt.includes(t));
    });
    if (sub.length === 1) return sub[0];
    // 5) small spelling slip in the surname ("Sigh" for "Singh")
    const typo = users.filter((u) => {
      const ut = tokens(u.fullName);
      if (ut.length < 2 || ut[0] !== first) return false;
      const ul = ut[ut.length - 1];
      return last.length >= 4 && Math.abs(ul.length - last.length) <= 1 && lev(ul, last) <= 1;
    });
    if (typo.length === 1) return typo[0];
  } else {
    // single word typed: unique match only
    const one = users.filter((u) => tokens(u.fullName).includes(nt[0]));
    if (one.length === 1) return one[0];
  }
  return null;
}

const ANIMATOR_HINTS = ['animator', 'एनीमेटर', 'अ‍ॅनिमेटर', 'अॅनिमेटर', 'अनिमेटर', 'field supervisor', 'staff name', 'name of staff', 'volunteer name'];

export function isAnimatorField(field: { name?: string; label?: string }): boolean {
  const t = `${field.label || ''} ${field.name || ''}`.toLowerCase();
  return ANIMATOR_HINTS.some((h) => t.includes(h));
}
