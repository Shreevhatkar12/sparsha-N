import * as XLSX from 'xlsx';
import { getSehatCampRoster } from '../services/sehat.service';
import type { SehatCamp } from '../services/sehat.service';

const LABELS: Record<string, string> = {
  parentName: 'Parent Name',
  height: 'Height',
  weight: 'Weight',
  age: 'Age',
  handgrip: 'Handgrip',
  bp: 'BP',
  hb: 'Hemoglobin Count',
  rightEye: 'Right Eye No.',
  leftEye: 'Left Eye No.',
  eye: 'Eye Issue',
  nose: 'Nose Issue',
  mouth: 'Mouth Issue',
  ear: 'Ear Issue',
  throat: 'Throat Issue',
  teeth: 'Teeth Problem',
  specs: 'Specs Given / Advised',
  medicine: 'Medicine Given',
  problem: 'Problem Found',
  remark: 'Remark',
};

async function campRows(camp: SehatCamp) {
  const res = await getSehatCampRoster(camp.id);
  const isParent = res.camp.audience === 'parent';
  const recs = res.records || {};
  const val = (r: unknown, k: string) => (r as Record<string, unknown>)[k];

  const used = Object.keys(LABELS).filter((k) =>
    Object.values(recs).some((r) => val(r, k) !== undefined && val(r, k) !== ''),
  );

  const rows = [...res.students]
    .sort((a, b) => (a.center?.name || '').localeCompare(b.center?.name || '') || a.fullName.localeCompare(b.fullName))
    .map((s, i) => {
      const r = recs[s.id];
      const has = !!r;
      const absent = has && val(r, 'absent') === true;
      const row: Record<string, unknown> = {
        'Sr.': i + 1,
        [isParent ? 'Student' : 'Student Name']: s.fullName,
        Center: s.center?.name || '',
        Std: s.standard || '',
        Status: !has ? 'Not recorded' : absent ? 'Absent' : 'Present',
      };
      for (const k of used) row[LABELS[k]] = absent || !has ? '' : String(val(r, k) ?? '');
      return row;
    });

  const present = rows.filter((r) => r.Status === 'Present').length;
  const absent = rows.filter((r) => r.Status === 'Absent').length;
  return { rows, isParent, present, absent, none: rows.length - present - absent };
}

// Downloads the selected health camps in ONE Excel file: a sheet per camp
// (every student / parent with Present / Absent) plus a Summary sheet, so the
// numbers can be cross-checked against the paper sheets.
export async function downloadCampSheets(camps: SehatCamp[]) {
  const wb = XLSX.utils.book_new();
  const summary: unknown[][] = [['Camp', 'Date', 'Hospital', 'Audience', 'Total', 'Present', 'Absent', 'Not recorded']];
  const used = new Set<string>();

  for (const camp of camps) {
    const r = await campRows(camp);
    const date = String(camp.date).slice(0, 10);
    summary.push([camp.campType, date, camp.hospital, r.isParent ? 'Parents' : 'Students', r.rows.length, r.present, r.absent, r.none]);

    let name = `${camp.campType} ${date}`.replace(/[\\/?*[\]:]/g, '').slice(0, 28);
    let n = 2;
    while (used.has(name.toLowerCase())) name = `${name.slice(0, 25)} ${n++}`;
    used.add(name.toLowerCase());
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(r.rows.length ? r.rows : [{ Info: 'No students' }]), name);
  }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), 'Summary');
  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, camps.length === 1 ? `${camps[0].campType}-${String(camps[0].date).slice(0, 10)}.xlsx`.replace(/[^\w.-]+/g, '_') : `Health-camps-${stamp}.xlsx`);
}
