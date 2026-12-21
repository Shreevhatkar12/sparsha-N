// Quarterly (students) / half-yearly (parents) health-camp report.
// Academic year runs June -> May:
//   Students: Q1 Jun-Aug, Q2 Sep-Nov, Q3 Dec-Feb, Q4 Mar-May
//   Parents : H1 Jun-Nov, H2 Dec-May
// A camp's period comes from its camp date. "Present" = a record that is
// not marked absent. Std / gender / center / program filters are applied
// to the student (for parent camps: the child the parent is linked to).
import prisma from '../lib/prisma.js';

const TEMPLATE = 'Sehat Health Camps';

type StLike = {
  id: string;
  fullName: string;
  standard: string | null;
  gender: string | null;
  centerId: string;
  programId: string;
  center: { name: string } | null;
  program: { name: string } | null;
};
// Hand-added participants (guests) stored inside a camp, shaped like students.
function guestsOf(d: Record<string, unknown>): StLike[] {
  return Object.entries(asObj(d.guests)).map(([id, v]) => {
    const g = asObj(v);
    return {
      id,
      fullName: String(g.name ?? ''),
      standard: String(g.standard ?? ''),
      gender: String(g.gender ?? ''),
      centerId: String(g.centerId ?? ''),
      programId: String(g.programId ?? ''),
      center: { name: String(g.centerName ?? '') },
      program: { name: String(g.programName ?? '') },
    };
  });
}

const asObj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

function academicStartYear(d: Date) {
  return d.getUTCMonth() + 1 >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
}
function quarterOf(d: Date) {
  const m = d.getUTCMonth() + 1;
  if (m >= 6 && m <= 8) return 1;
  if (m >= 9 && m <= 11) return 2;
  if (m === 12 || m <= 2) return 3;
  return 4;
}
const halfOf = (d: Date) => {
  const m = d.getUTCMonth() + 1;
  return m >= 6 && m <= 11 ? 1 : 2;
};

// Program colour groups used by the report graph.
type Grp = 'shiksha' | 'sanskar' | 'swayam' | 'other';
const GROUPS: Grp[] = ['shiksha', 'sanskar', 'swayam', 'other'];
function groupOf(name?: string | null): Grp {
  const n = (name || '').toLowerCase();
  if (n.includes('shiksha')) return 'shiksha';
  if (n.includes('sanskar')) return 'sanskar';
  if (n.includes('swayam')) return 'swayam'; // Swayam + Swayam 2
  return 'other';
}
const emptyGrp = (): Record<Grp, number> => ({ shiksha: 0, sanskar: 0, swayam: 0, other: 0 });

const Q_LABELS: Record<number, string> = {
  1: 'Quarter 1 (Jun–Aug)',
  2: 'Quarter 2 (Sep–Nov)',
  3: 'Quarter 3 (Dec–Feb)',
  4: 'Quarter 4 (Mar–May)',
};
const H_LABELS: Record<number, string> = {
  1: 'Health Camp 1 (Jun–Nov)',
  2: 'Health Camp 2 (Dec–May)',
};

// scopeCenterIds: when set, only students of these centers are counted
// (used for Field Supervisors — they see just their assigned centers).
export async function getHealthCampReport(query: Record<string, unknown>, scopeCenterIds?: string[]) {
  const audience = query.audience === 'parent' ? 'parent' : 'student';
  const now = new Date();
  const defaultYear = academicStartYear(now);
  const year = /^\d{4}$/.test(String(query.year ?? '')) ? Number(query.year) : defaultYear;
  const periodRaw = Number(query.period); // quarter (1-4) or half (1-2); empty = all
  const fCenter = String(query.centerId ?? '') || undefined;
  const fProgram = String(query.programId ?? '') || undefined;
  const fStd = String(query.standard ?? '').trim() || undefined;
  const fGender = ['male', 'female', 'other'].includes(String(query.gender)) ? String(query.gender) : undefined;

  const tpl = await prisma.formTemplate.findFirst({ where: { name: TEMPLATE } });
  const subs = tpl
    ? await prisma.formSubmission.findMany({ where: { templateId: tpl.id }, select: { id: true, data: true } })
    : [];

  type Camp = { date: Date; records: Record<string, unknown> };
  const guestList: StLike[] = [];
  const camps: Camp[] = [];
  const years = new Set<number>([defaultYear]);
  for (const s of subs) {
    const d = asObj(s.data);
    if (d.sehatCamp !== true || String(d.audience ?? 'student') !== audience) continue;
    const date = new Date(String(d.date ?? ''));
    if (Number.isNaN(date.getTime())) continue;
    years.add(academicStartYear(date));
    if (academicStartYear(date) !== year) continue;
    camps.push({ date, records: asObj(d.records) });
    guestList.push(...guestsOf(d));
  }

  const ids = Array.from(new Set(camps.flatMap((c) => Object.keys(c.records)))).filter((x) => !x.startsWith('g_'));
  const students = ids.length
    ? await prisma.student.findMany({
        where: { id: { in: ids } },
        select: { id: true, standard: true, gender: true, centerId: true, programId: true, center: { select: { name: true } }, program: { select: { name: true } } },
      })
    : [];
  const stMap = new Map<string, any>(students.map((s) => [s.id, s] as const));
  for (const g of guestList) stMap.set(g.id, g);

  const bucketOf = (d: Date) => (audience === 'parent' ? halfOf(d) : quarterOf(d));
  const labels = audience === 'parent' ? H_LABELS : Q_LABELS;
  const keys = audience === 'parent' ? [1, 2] : [1, 2, 3, 4];

  const bucketPresent = new Map<number, number>(keys.map((k) => [k, 0]));
  const bucketCamps = new Map<number, number>(keys.map((k) => [k, 0]));
  const bucketGrp = new Map<number, Record<Grp, number>>(keys.map((k) => [k, emptyGrp()]));
  const centerPresent = new Map<string, number>();
  const centerGrp = new Map<string, Record<Grp, number>>();

  for (const c of camps) {
    const b = bucketOf(c.date);
    let campCounted = false;
    for (const [sid, rec] of Object.entries(c.records)) {
      if (asObj(rec).absent === true) continue;
      const st = stMap.get(sid);
      if (!st) continue;
      if (scopeCenterIds && !scopeCenterIds.includes(st.centerId)) continue;
      if (fCenter && st.centerId !== fCenter) continue;
      if (fProgram && st.programId !== fProgram) continue;
      if (fStd && (st.standard || '').trim() !== fStd) continue;
      if (fGender && st.gender !== fGender) continue;
      campCounted = true;
      const g = groupOf(st.program?.name);
      bucketPresent.set(b, (bucketPresent.get(b) || 0) + 1);
      bucketGrp.get(b)![g] += 1;
      if (periodRaw === b) {
        const name = st.center?.name || 'Unknown center';
        centerPresent.set(name, (centerPresent.get(name) || 0) + 1);
        if (!centerGrp.has(name)) centerGrp.set(name, emptyGrp());
        centerGrp.get(name)![g] += 1;
      }
    }
    if (campCounted) bucketCamps.set(b, (bucketCamps.get(b) || 0) + 1);
  }

  const buckets = keys.map((k) => ({
    key: k,
    label: labels[k],
    short: audience === 'parent' ? `Camp ${k}` : `Q${k}`,
    present: bucketPresent.get(k) || 0,
    camps: bucketCamps.get(k) || 0,
    ...bucketGrp.get(k)!,
  }));
  const byCenter = Array.from(centerPresent.entries())
    .map(([center, present]) => ({ center, present, ...(centerGrp.get(center) ?? emptyGrp()) }))
    .sort((a, b) => b.present - a.present);

  // Filter options
  const [centers, programs, stdRows] = await Promise.all([
    prisma.center.findMany({ where: { isActive: true, ...(scopeCenterIds ? { id: { in: scopeCenterIds } } : {}) }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.program.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.student.findMany({ where: { isActive: true }, select: { standard: true }, distinct: ['standard'] }),
  ]);

  return {
    audience,
    year,
    yearLabel: `${year}-${String(year + 1).slice(-2)}`,
    period: keys.includes(periodRaw) ? periodRaw : null,
    totalPresent: buckets.reduce((a, b) => a + b.present, 0),
    buckets,
    byCenter,
    filterOptions: {
      years: Array.from(years).sort((a, b) => b - a).map((y) => ({ value: y, label: `${y}-${String(y + 1).slice(-2)}` })),
      centers,
      programs,
      standards: stdRows.map((r) => r.standard).filter((x): x is string => !!x && x.trim() !== '').sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
      periods: keys.map((k) => ({ value: k, label: labels[k] })),
    },
  };
}

// ----------------------------------------------------------------------
// Camp-wise table: every health camp with its PRESENT count (and the names),
// filterable by year, quarter, camp type, center, program, std, gender,
// audience and student name. Updates automatically as camps are filled.
// ----------------------------------------------------------------------
export async function getHealthCampTable(query: Record<string, unknown>, scopeCenterIds?: string[]) {
  const aud = ['student', 'parent'].includes(String(query.audience)) ? String(query.audience) : '';
  const defaultYear = academicStartYear(new Date());
  const year = /^\d{4}$/.test(String(query.year ?? '')) ? Number(query.year) : defaultYear;
  const quarter = Number(query.quarter) >= 1 && Number(query.quarter) <= 4 ? Number(query.quarter) : null;
  const fType = String(query.campType ?? '').trim();
  const fCenter = String(query.centerId ?? '') || undefined;
  const fProgram = String(query.programId ?? '') || undefined;
  const fStd = String(query.standard ?? '').trim() || undefined;
  const fGender = ['male', 'female', 'other'].includes(String(query.gender)) ? String(query.gender) : undefined;
  const needle = String(query.q ?? '').trim().toLowerCase();
  const studentFiltered = !!(fCenter || fProgram || fStd || fGender || needle);

  const tpl = await prisma.formTemplate.findFirst({ where: { name: TEMPLATE } });
  const subs = tpl
    ? await prisma.formSubmission.findMany({ where: { templateId: tpl.id }, select: { id: true, data: true } })
    : [];

  const guestList: StLike[] = [];
  type Raw = { id: string; date: Date; campType: string; hospital: string; audience: string; records: Record<string, unknown> };
  const raws: Raw[] = [];
  const years = new Set<number>([defaultYear]);
  const types = new Set<string>();
  for (const s of subs) {
    const d = asObj(s.data);
    if (d.sehatCamp !== true) continue;
    const date = new Date(String(d.date ?? ''));
    if (Number.isNaN(date.getTime())) continue;
    years.add(academicStartYear(date));
    const campType = String(d.campType ?? '').trim() || 'Health Camp';
    types.add(campType);
    if (academicStartYear(date) !== year) continue;
    const audience = String(d.audience ?? 'student');
    if (aud && audience !== aud) continue;
    if (fType && campType !== fType) continue;
    if (quarter && quarterOf(date) !== quarter) continue;
    guestList.push(...guestsOf(d));
    raws.push({ id: s.id, date, campType, hospital: String(d.hospital ?? ''), audience, records: asObj(d.records) });
  }

  const ids = Array.from(new Set(raws.flatMap((c) => Object.keys(c.records)))).filter((x) => !x.startsWith('g_'));
  const students = ids.length
    ? await prisma.student.findMany({
        where: { id: { in: ids } },
        select: { id: true, fullName: true, standard: true, gender: true, centerId: true, programId: true, center: { select: { name: true } }, program: { select: { name: true } } },
      })
    : [];
  const stMap = new Map<string, any>(students.map((s) => [s.id, s] as const));
  for (const g of guestList) stMap.set(g.id, g);

  const camps = raws
    .map((c) => {
      const present: { name: string; center: string; std: string; program: string; gender: string }[] = [];
      for (const [sid, rec] of Object.entries(c.records)) {
        if (asObj(rec).absent === true) continue;
        const st = stMap.get(sid);
        if (!st) continue;
        if (scopeCenterIds && !scopeCenterIds.includes(st.centerId)) continue;
        if (fCenter && st.centerId !== fCenter) continue;
        if (fProgram && st.programId !== fProgram) continue;
        if (fStd && (st.standard || '').trim() !== fStd) continue;
        if (fGender && st.gender !== fGender) continue;
        if (needle && !st.fullName.toLowerCase().includes(needle)) continue;
        present.push({
          name: st.fullName,
          center: st.center?.name || '',
          std: st.standard || '',
          program: st.program?.name || '',
          gender: st.gender || '',
        });
      }
      present.sort((a, b) => a.center.localeCompare(b.center) || a.name.localeCompare(b.name));
      return {
        id: c.id,
        campType: c.campType,
        hospital: c.hospital,
        audience: c.audience,
        date: c.date.toISOString(),
        quarter: quarterOf(c.date),
        present: present.length,
        students: present,
      };
    })
    .filter((c) => !studentFiltered || c.present > 0)
    .sort((a, b) => b.date.localeCompare(a.date));

  const [centers, programs, stdRows] = await Promise.all([
    prisma.center.findMany({ where: { isActive: true, ...(scopeCenterIds ? { id: { in: scopeCenterIds } } : {}) }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.program.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.student.findMany({ where: { isActive: true }, select: { standard: true }, distinct: ['standard'] }),
  ]);

  return {
    year,
    yearLabel: `${year}-${String(year + 1).slice(-2)}`,
    totalCamps: camps.length,
    totalPresent: camps.reduce((a, c) => a + c.present, 0),
    camps,
    filterOptions: {
      years: Array.from(years).sort((a, b) => b - a).map((y) => ({ value: y, label: `${y}-${String(y + 1).slice(-2)}` })),
      campTypes: Array.from(types).sort(),
      centers,
      programs,
      standards: stdRows.map((r) => r.standard).filter((x): x is string => !!x && x.trim() !== '').sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    },
  };
}
