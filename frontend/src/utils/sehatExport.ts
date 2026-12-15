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

// Downloads one health camp as an Excel sheet: every student / parent with
// Present / Absent, so the numbers can be cross-checked against paper sheets.
export async function downloadCampSheet(camp: SehatCamp) {
  const res = await getSehatCampRoster(camp.id);
  const isParent = res.camp.audience === 'parent';
  const recs = res.records || {};

  const used = Object.keys(LABELS).filter((k) =>
    Object.values(recs).some((r) => (r as Record<string, unknown>)[k] !== undefined && (r as Record<string, unknown>)[k] !== ''),
  );

  const rows = [...res.students]
    .sort((a, b) => (a.center?.name || '').localeCompare(b.center?.name || '') || a.fullName.localeCompare(b.fullName))
    .map((s, i) => {
      const r = (recs[s.id] || {}) as Record<string, unknown>;
      const has = !!recs[s.id];
      const row: Record<string, unknown> = {
        'Sr.': i + 1,
        [isParent ? 'Student' : 'Student Name']: s.fullName,
        Center: s.center?.name || '',
        Std: s.standard || '',
        Status: !has ? 'Not recorded' : r.absent === true ? 'Absent' : 'Present',
      };
      for (const k of used) row[LABELS[k]] = r.absent === true ? '' : String(r[k] ?? '');
      return row;
    });

  const present = rows.filter((r) => r.Status === 'Present').length;
  const absent = rows.filter((r) => r.Status === 'Absent').length;
  const none = rows.length - present - absent;

  const ws = XLSX.utils.json_to_sheet(rows);
  const summary = XLSX.utils.aoa_to_sheet([
    ['Camp', camp.campType],
    ['Hospital', camp.hospital],
    ['Date', camp.date],
    ['Audience', isParent ? 'Parents' : 'Students'],
    ['Total', rows.length],
    ['Present', present],
    ['Absent', absent],
    ['Not recorded', none],
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Present-Absent');
  XLSX.utils.book_append_sheet(wb, summary, 'Summary');
  const name = `${camp.campType}-${String(camp.date).slice(0, 10)}`.replace(/[^\w.-]+/g, '_');
  XLSX.writeFile(wb, `${name}.xlsx`);
}
