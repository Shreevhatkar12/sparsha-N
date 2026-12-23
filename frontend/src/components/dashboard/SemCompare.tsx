import React, { useMemo, useState } from "react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, LabelList } from "recharts";
import type { SemCell, SemCompareData } from "../../services/reports.service";

type Group = "all" | "sanskar" | "swayam";
const GROUPS: Array<{ key: Group; label: string }> = [
  { key: "all", label: "All" },
  { key: "sanskar", label: "Sanskar" },
  { key: "swayam", label: "Swayam" },
];

// Sem Baseline vs Sem Endline — average % per subject, so improvement is
// easy to see. Follows the dashboard filters; the small toggle narrows it
// to one program.
type SemSel = "overall" | "sem1" | "sem2";
const SEMS: Array<{ key: SemSel; label: string }> = [
  { key: "overall", label: "Overall" },
  { key: "sem1", label: "Sem 1" },
  { key: "sem2", label: "Sem 2" },
];

const SUBJECTS = ["English", "Maths", "EVS/Science", "Overall"];

export const SemCompare: React.FC<{
  data?: SemCompareData;
  cells?: SemCell[];
  options?: { centers: { id: string; name: string }[]; standards: string[] };
}> = ({ data, cells, options }) => {
  const [group, setGroup] = useState<Group>("all");
  const [sem, setSem] = useState<SemSel>("overall");
  const [centerId, setCenterId] = useState("");
  const [std, setStd] = useState("");
  const semCode = sem === "overall" ? "all" : sem === "sem1" ? "1" : "2";

  // Totals are added up from the small cells, so Center / Std can be mixed freely.
  const computed = useMemo(() => {
    if (!cells) return null;
    return SUBJECTS.map((sj) => {
      const acc = { baseline: { obt: 0, max: 0, n: 0 }, endline: { obt: 0, max: 0, n: 0 } } as Record<string, { obt: number; max: number; n: number }>;
      for (const c of cells) {
        if (c.sem !== semCode || c.grp !== group || c.subject !== sj) continue;
        if (centerId && c.centerId !== centerId) continue;
        if (std && c.std !== std) continue;
        const a = acc[c.kind];
        if (!a) continue;
        a.obt += c.obt;
        a.max += c.max;
        a.n += c.students;
      }
      const pct = (a: { obt: number; max: number }) => (a.max > 0 ? Math.round((a.obt / a.max) * 1000) / 10 : null);
      const bp = pct(acc.baseline);
      const ep = pct(acc.endline);
      return {
        subject: sj,
        baseline: bp,
        endline: ep,
        improvement: bp !== null && ep !== null ? Math.round((ep - bp) * 10) / 10 : null,
        baselineStudents: acc.baseline.n,
        endlineStudents: acc.endline.n,
      };
    });
  }, [cells, semCode, group, centerId, std]);

  const set = sem === "overall" ? data : data?.[sem];
  const title =
    sem === "overall" ? "Sem Baseline vs Sem Endline (Sem 1 + Sem 2)" : `Sem ${sem === "sem1" ? 1 : 2} Baseline vs Sem ${sem === "sem1" ? 1 : 2} Endline`;
  const [view, setView] = useState<"graph" | "table">("graph");
  const rows = computed ?? set?.[group] ?? [];
  const hasData = rows.some((r) => r.baseline !== null || r.endline !== null);
  const chart = rows.map((r) => ({ subject: r.subject, Baseline: r.baseline ?? 0, Endline: r.endline ?? 0 }));
  const pill = (active: boolean) =>
    `px-3 py-1 text-xs font-bold ${active ? "bg-primary text-white" : "bg-white text-neutral-500"}`;

  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-neutral-900">{title}</h3>
          <p className="mt-1 text-[11px] font-medium text-neutral-400">Average % per subject — full academic year (June to May), not limited to the selected month</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {options && cells && (
            <>
              <select
                value={centerId}
                onChange={(e) => setCenterId(e.target.value)}
                className="h-8 rounded-lg border border-neutral-200 bg-white px-2 text-xs font-medium text-neutral-700"
              >
                <option value="">All centers</option>
                {options.centers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <select
                value={std}
                onChange={(e) => setStd(e.target.value)}
                className="h-8 rounded-lg border border-neutral-200 bg-white px-2 text-xs font-medium text-neutral-700"
              >
                <option value="">All std</option>
                {options.standards.map((x) => (
                  <option key={x} value={x}>{x}</option>
                ))}
              </select>
            </>
          )}
          <div className="inline-flex overflow-hidden rounded-lg border border-neutral-200">
            {SEMS.map((x) => (
              <button key={x.key} type="button" className={pill(sem === x.key)} onClick={() => setSem(x.key)}>
                {x.label}
              </button>
            ))}
          </div>
          <div className="inline-flex overflow-hidden rounded-lg border border-neutral-200">
            {GROUPS.map((g) => (
              <button key={g.key} type="button" className={pill(group === g.key)} onClick={() => setGroup(g.key)}>
                {g.label}
              </button>
            ))}
          </div>
          <div className="inline-flex overflow-hidden rounded-lg border border-neutral-200">
            <button type="button" className={pill(view === "graph")} onClick={() => setView("graph")}>Graph</button>
            <button type="button" className={pill(view === "table")} onClick={() => setView("table")}>Table</button>
          </div>
        </div>
      </div>

      {!hasData ? (
        <p className="mt-6 text-sm text-neutral-500">No Baseline / Endline marks for this selection.</p>
      ) : view === "graph" ? (
        <div className="mt-4" style={{ width: "100%", height: 300 }}>
          <ResponsiveContainer>
            <BarChart data={chart} margin={{ top: 16, right: 8, bottom: 8, left: 0 }} barGap={4}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eef1f4" vertical={false} />
              <XAxis dataKey="subject" tick={{ fontSize: 12, fill: "#6b7280" }} tickLine={false} />
              <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 12, fill: "#6b7280" }} tickLine={false} axisLine={false} />
              <Tooltip formatter={(v) => `${v ?? 0}%`} cursor={{ fill: "#f6f8fa" }} />
              <Legend />
              <Bar dataKey="Baseline" fill="#94a3b8" radius={[4, 4, 0, 0]} maxBarSize={48}>
                <LabelList dataKey="Baseline" position="top" fontSize={11} formatter={(v) => (Number(v) > 0 ? `${v}%` : "")} />
              </Bar>
              <Bar dataKey="Endline" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={48}>
                <LabelList dataKey="Endline" position="top" fontSize={11} formatter={(v) => (Number(v) > 0 ? `${v}%` : "")} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase text-neutral-400">
                <th className="py-2 pr-3">Subject</th>
                <th className="py-2 pr-3">Baseline %</th>
                <th className="py-2 pr-3">Endline %</th>
                <th className="py-2 pr-3">Improvement</th>
                <th className="py-2 pr-3">Students (B / E)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.subject} className="border-t border-neutral-100">
                  <td className="py-2 pr-3 font-semibold text-neutral-800">{r.subject}</td>
                  <td className="py-2 pr-3">{r.baseline ?? "—"}{r.baseline !== null ? "%" : ""}</td>
                  <td className="py-2 pr-3">{r.endline ?? "—"}{r.endline !== null ? "%" : ""}</td>
                  <td className={`py-2 pr-3 font-bold ${r.improvement === null ? "text-neutral-400" : r.improvement >= 0 ? "text-green-600" : "text-red-600"}`}>
                    {r.improvement === null ? "—" : `${r.improvement > 0 ? "+" : ""}${r.improvement}%`}
                  </td>
                  <td className="py-2 pr-3 text-neutral-500">{r.baselineStudents} / {r.endlineStudents}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
