import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Download } from 'lucide-react';
import * as XLSX from 'xlsx';
import api from '../../services/api';
import { Card } from '../ui/Card';

type Person = { name: string; center: string; std: string; program: string; gender: string };
type CampRow = {
  id: string;
  campType: string;
  hospital: string;
  audience: string;
  date: string;
  quarter: number;
  present: number;
  students: Person[];
};
type TableData = {
  yearLabel: string;
  totalCamps: number;
  totalPresent: number;
  camps: CampRow[];
  filterOptions: {
    years: { value: number; label: string }[];
    campTypes: string[];
    centers: { id: string; name: string }[];
    programs: { id: string; name: string }[];
    standards: string[];
  };
};

const selectCls =
  'h-9 rounded-lg border border-neutral-300 bg-white px-2 text-xs text-neutral-800 focus:outline-none focus:ring-2 focus:ring-primary';

const fmt = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
};
const Q_SHORT: Record<number, string> = { 1: 'Q1 (Jun–Aug)', 2: 'Q2 (Sep–Nov)', 3: 'Q3 (Dec–Feb)', 4: 'Q4 (Mar–May)' };

// All health camps in one table: how many students / parents were PRESENT in
// each camp, with filters and an option to see the names. Auto-updates from
// the camp records.
export const HealthCampTable: React.FC = () => {
  const [data, setData] = useState<TableData | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [f, setF] = useState({
    year: '', quarter: '', campType: '', audience: '', centerId: '', programId: '', standard: '', gender: '', q: '',
  });
  const [qText, setQText] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setF((p) => (p.q === qText ? p : { ...p, q: qText })), 400);
    return () => clearTimeout(t);
  }, [qText]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const params = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ''));
    api
      .get<TableData>('/health-camp-report/table', { params })
      .then((r) => alive && setData(r.data))
      .catch(() => alive && setData(null))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [f]);

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLSelectElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  const toggle = (id: string) =>
    setOpen((cur) => {
      const n = new Set(cur);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const o = data?.filterOptions;
  const hasFilters = Object.values(f).some(Boolean);

  const download = () => {
    if (!data) return;
    const camps = data.camps.map((c) => ({
      'Health Camp': c.campType,
      Date: fmt(c.date),
      Quarter: Q_SHORT[c.quarter],
      For: c.audience === 'parent' ? 'Parents' : 'Students',
      Hospital: c.hospital,
      Present: c.present,
    }));
    const people = data.camps.flatMap((c) =>
      c.students.map((s) => ({
        'Health Camp': c.campType,
        Date: fmt(c.date),
        Quarter: Q_SHORT[c.quarter],
        Name: s.name,
        Center: s.center,
        Std: s.std,
        Program: s.program,
        Gender: s.gender,
      })),
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(camps.length ? camps : [{ Info: 'No data' }]), 'Camps');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(people.length ? people : [{ Info: 'No data' }]), 'Present names');
    XLSX.writeFile(wb, `Health-camp-present-${data.yearLabel}.xlsx`);
  };

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between flex-wrap gap-2 mb-1">
        <h3 className="text-sm font-semibold text-neutral-900">Health Camps — Present Count (camp-wise table)</h3>
        <div className="flex items-center gap-3">
          <span className="text-xs text-neutral-500">
            {data ? `${data.yearLabel} · ${data.totalCamps} camps · ${data.totalPresent} present` : ''}
          </span>
          <button
            type="button"
            onClick={download}
            disabled={!data || data.camps.length === 0}
            className="inline-flex items-center gap-1 rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-40"
          >
            <Download size={13} /> Download
          </button>
        </div>
      </div>
      <p className="text-[11px] text-neutral-500 mb-3">
        Every camp with its present count. Use the filters (quarter, camp type, center, program, std) — the count changes
        to match. Click a row to see the present names.
      </p>

      <div className="flex flex-wrap gap-2 mb-4">
        <select className={selectCls} value={f.year} onChange={set('year')}>
          <option value="">Current year</option>
          {o?.years.map((y) => (
            <option key={y.value} value={y.value}>{y.label}</option>
          ))}
        </select>
        <select className={selectCls} value={f.quarter} onChange={set('quarter')}>
          <option value="">All quarters</option>
          {[1, 2, 3, 4].map((q) => (
            <option key={q} value={q}>{Q_SHORT[q]}</option>
          ))}
        </select>
        <select className={selectCls} value={f.campType} onChange={set('campType')}>
          <option value="">All health camps</option>
          {o?.campTypes.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
        <select className={selectCls} value={f.audience} onChange={set('audience')}>
          <option value="">Students + Parents</option>
          <option value="student">Students</option>
          <option value="parent">Parents</option>
        </select>
        <select className={selectCls} value={f.centerId} onChange={set('centerId')}>
          <option value="">All centers</option>
          {o?.centers.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select className={selectCls} value={f.programId} onChange={set('programId')}>
          <option value="">All programs</option>
          {o?.programs.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <select className={selectCls} value={f.standard} onChange={set('standard')}>
          <option value="">All std</option>
          {o?.standards.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <select className={selectCls} value={f.gender} onChange={set('gender')}>
          <option value="">All genders</option>
          <option value="male">Male</option>
          <option value="female">Female</option>
          <option value="other">Other</option>
        </select>
        <input
          className={`${selectCls} w-44`}
          placeholder="Search student name…"
          value={qText}
          onChange={(e) => setQText(e.target.value)}
        />
        {hasFilters && (
          <button
            type="button"
            className="text-xs text-primary font-semibold px-2"
            onClick={() => {
              setQText('');
              setF({ year: '', quarter: '', campType: '', audience: '', centerId: '', programId: '', standard: '', gender: '', q: '' });
            }}
          >
            Clear
          </button>
        )}
      </div>

      {loading && !data ? (
        <div className="text-xs text-neutral-400 py-10 text-center">Loading…</div>
      ) : !data || data.camps.length === 0 ? (
        <div className="text-xs text-neutral-400 py-10 text-center">No health camps for these filters.</div>
      ) : (
        <div className={`overflow-x-auto rounded-lg border border-neutral-100 ${loading ? 'opacity-60' : ''}`}>
          <table className="min-w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs text-neutral-600">
              <tr>
                <th className="px-3 py-2 w-8" />
                <th className="px-3 py-2 font-bold">Health Camp</th>
                <th className="px-3 py-2 font-bold">Date</th>
                <th className="px-3 py-2 font-bold">Quarter</th>
                <th className="px-3 py-2 font-bold">For</th>
                <th className="px-3 py-2 font-bold text-right">Present</th>
              </tr>
            </thead>
            <tbody>
              {data.camps.map((c) => (
                <React.Fragment key={c.id}>
                  <tr className="border-t border-neutral-100 hover:bg-neutral-50/60 cursor-pointer" onClick={() => toggle(c.id)}>
                    <td className="px-3 py-2 text-neutral-400">
                      {open.has(c.id) ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </td>
                    <td className="px-3 py-2 font-semibold text-neutral-900">
                      {c.campType}
                      {c.hospital && <span className="block text-[10px] font-normal text-neutral-400">{c.hospital}</span>}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-neutral-700">{fmt(c.date)}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-neutral-700">{Q_SHORT[c.quarter]}</td>
                    <td className="px-3 py-2 text-neutral-700">{c.audience === 'parent' ? 'Parents' : 'Students'}</td>
                    <td className="px-3 py-2 text-right font-bold text-success-600">{c.present}</td>
                  </tr>
                  {open.has(c.id) && (
                    <tr className="bg-neutral-50/70">
                      <td />
                      <td colSpan={5} className="px-3 py-2">
                        {c.students.length === 0 ? (
                          <p className="text-xs text-neutral-400">No present names for these filters.</p>
                        ) : (
                          <table className="w-full text-xs">
                            <thead className="text-left text-neutral-500">
                              <tr>
                                <th className="py-1 pr-3 w-10">#</th>
                                <th className="py-1 pr-3">Name</th>
                                <th className="py-1 pr-3">Center</th>
                                <th className="py-1 pr-3">Std</th>
                                <th className="py-1 pr-3">Program</th>
                              </tr>
                            </thead>
                            <tbody>
                              {c.students.map((s, i) => (
                                <tr key={`${s.name}-${i}`} className="border-t border-neutral-100">
                                  <td className="py-1 pr-3 text-neutral-400">{i + 1}</td>
                                  <td className="py-1 pr-3 font-medium text-neutral-800">{s.name}</td>
                                  <td className="py-1 pr-3">{s.center}</td>
                                  <td className="py-1 pr-3 capitalize">{s.std}</td>
                                  <td className="py-1 pr-3">{s.program}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
};
