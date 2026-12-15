import React, { useEffect, useState } from 'react';
import { HeartPulse } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, LabelList } from 'recharts';
import api from '../../services/api';
import { Card } from '../ui/Card';
import { HealthCampTable } from './HealthCampTable';

type Grp = { shiksha: number; sanskar: number; swayam: number; other: number };

const GROUP_META: { key: keyof Grp; label: string; color: string }[] = [
  { key: 'shiksha', label: 'Shiksha', color: '#3b82f6' },
  { key: 'sanskar', label: 'Sanskar', color: '#f87171' },
  { key: 'swayam', label: 'Swayam / Swayam 2', color: '#22c55e' },
  { key: 'other', label: 'Other programs', color: '#9ca3af' },
];

type Report = {
  audience: 'student' | 'parent';
  year: number;
  yearLabel: string;
  period: number | null;
  totalPresent: number;
  buckets: ({ key: number; label: string; short: string; present: number; camps: number } & Grp)[];
  byCenter: ({ center: string; present: number } & Grp)[];
  filterOptions: {
    years: { value: number; label: string }[];
    centers: { id: string; name: string }[];
    programs: { id: string; name: string }[];
    standards: string[];
    periods: { value: number; label: string }[];
  };
};

const AXIS = '#6b7280';
const selectCls =
  'h-9 rounded-lg border border-neutral-300 bg-white px-2 text-xs text-neutral-800 focus:outline-none focus:ring-2 focus:ring-primary';

const ReportCard: React.FC<{ audience: 'student' | 'parent' }> = ({ audience }) => {
  const isParent = audience === 'parent';
  const [data, setData] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [f, setF] = useState({ year: '', period: '', centerId: '', programId: '', standard: '', gender: '' });

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .get<Report>('/health-camp-report', { params: { audience, ...f } })
      .then((r) => alive && setData(r.data))
      .catch(() => alive && setData(null))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [audience, f]);

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLSelectElement>) =>
    setF((p) => ({ ...p, [k]: e.target.value }));

  const o = data?.filterOptions;
  const byCenterView = !!data?.period;
  const chartData = byCenterView
    ? (data?.byCenter ?? []).map((c) => ({ name: c.center, present: c.present, zero: 0, shiksha: c.shiksha, sanskar: c.sanskar, swayam: c.swayam, other: c.other }))
    : (data?.buckets ?? []).map((b) => ({ name: b.short, present: b.present, zero: 0, camps: b.camps, shiksha: b.shiksha, sanskar: b.sanskar, swayam: b.swayam, other: b.other }));

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between flex-wrap gap-2 mb-1">
        <h3 className="text-sm font-semibold text-neutral-900">
          {isParent ? 'Parents — Health Camp Report (Half-yearly)' : 'Students — Health Camp Report (Quarterly)'}
        </h3>
        <span className="text-xs text-neutral-500">
          {data ? `${data.yearLabel} · ${data.totalPresent} present` : ''}
        </span>
      </div>
      <p className="text-[11px] text-neutral-500 mb-3">
        {isParent
          ? 'Camp 1 = Jun–Nov, Camp 2 = Dec–May. Filters apply to the child the parent is linked to.'
          : 'Q1 Jun–Aug · Q2 Sep–Nov · Q3 Dec–Feb · Q4 Mar–May. Pick a quarter to see center-wise present students.'}
      </p>

      <div className="flex flex-wrap gap-2 mb-4">
        <select className={selectCls} value={f.year} onChange={set('year')}>
          <option value="">Current year</option>
          {o?.years.map((y) => (
            <option key={y.value} value={y.value}>{y.label}</option>
          ))}
        </select>
        <select className={selectCls} value={f.period} onChange={set('period')}>
          <option value="">{isParent ? 'All camps' : 'All quarters'}</option>
          {o?.periods.map((p) => (
            <option key={p.value} value={p.value}>{p.label}</option>
          ))}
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
      </div>

      {loading ? (
        <div className="text-xs text-neutral-400 py-16 text-center">Loading…</div>
      ) : chartData.length === 0 || chartData.every((d) => d.present === 0) ? (
        <div className="text-xs text-neutral-400 py-16 text-center">No health camp data for these filters.</div>
      ) : (
        <>
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={chartData} margin={{ top: 16, right: 12, bottom: 28, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eef1f4" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: AXIS }} tickLine={false} interval={0} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: AXIS }} tickLine={false} axisLine={false} />
              {isParent ? (
                <>
                  <Tooltip cursor={{ fill: '#f6f8fa' }} formatter={(v) => [String(v ?? 0), 'Present']} />
                  <Bar dataKey="present" name="Present" fill="#a855f7" radius={[4, 4, 0, 0]} barSize={36}>
                    <LabelList dataKey="present" position="top" fontSize={11} fill={AXIS} />
                  </Bar>
                </>
              ) : (
                <>
                  <Tooltip
                    cursor={{ fill: '#f6f8fa' }}
                    content={({ active, payload, label }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0].payload as Record<string, number>;
                      return (
                        <div className="rounded-lg border border-neutral-200 bg-white p-2 shadow text-xs">
                          <p className="font-bold text-neutral-700 mb-1">{label}</p>
                          {GROUP_META.filter((g) => row[g.key] > 0).map((g) => (
                            <p key={g.key} style={{ color: g.color }} className="font-semibold">
                              {g.label}: {row[g.key]}
                            </p>
                          ))}
                          <p className="font-bold text-neutral-800 mt-1 border-t border-neutral-100 pt-1">Total present: {row.present}</p>
                        </div>
                      );
                    }}
                  />
                  {GROUP_META.map((g) => (
                    <Bar key={g.key} dataKey={g.key} name={g.label} stackId="a" fill={g.color} barSize={36} />
                  ))}
                  <Bar dataKey="zero" stackId="a" fill="transparent" legendType="none" isAnimationActive={false}>
                    <LabelList dataKey="present" position="top" fontSize={11} fill={AXIS} />
                  </Bar>
                </>
              )}
            </BarChart>
          </ResponsiveContainer>
          {!isParent && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2">
              {GROUP_META.map((g) => (
                <div key={g.key} className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: g.color }} />
                  <span className="text-[11px] font-bold text-neutral-500">{g.label}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Card>
  );
};

export const HealthCampReport: React.FC = () => (
  <div className="space-y-6">
    <div className="flex items-center gap-2">
      <HeartPulse size={16} className="text-primary" />
      <h2 className="text-sm font-semibold text-neutral-900">Health Camp Report</h2>
    </div>
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <ReportCard audience="student" />
      <ReportCard audience="parent" />
    </div>
    <HealthCampTable />
  </div>
);
