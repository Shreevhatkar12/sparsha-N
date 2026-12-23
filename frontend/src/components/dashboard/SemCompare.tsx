import React, { useEffect, useMemo, useRef, useState } from "react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, LabelList } from "recharts";
import type { SemCell } from "../../services/reports.service";

// Sem Baseline vs Sem Endline. Every filter is multi-select; nothing selected
// means "All". Baseline / Endline % are added up from the selected exams, and
// the Grades button shows how many students got A / B / C / D / E — for the
// same filters.

const SUBJECTS = ["English", "Maths", "EVS/Science", "Overall"];
const EXAMS = [
  { code: "1b", label: "Sem 1 Baseline", kind: "baseline" },
  { code: "1e", label: "Sem 1 Endline", kind: "endline" },
  { code: "2b", label: "Sem 2 Baseline", kind: "baseline" },
  { code: "2e", label: "Sem 2 Endline", kind: "endline" },
];
const EXAM_LABEL: Record<string, string> = {
  "1b": "Sem 1 Baseline", "1e": "Sem 1 Endline", "2b": "Sem 2 Baseline", "2e": "Sem 2 Endline",
  xb: "Sem Baseline", xe: "Sem Endline",
};
const PROGRAMS = [
  { code: "sanskar", label: "Sanskar" },
  { code: "swayam", label: "Swayam" },
  { code: "other", label: "Other programs" },
];
const GRADES = [
  { g: "A", label: "A (80%+)", cls: "bg-green-50 text-green-700" },
  { g: "B", label: "B (60–79%)", cls: "bg-blue-50 text-blue-700" },
  { g: "C", label: "C (50–59%)", cls: "bg-yellow-50 text-yellow-700" },
  { g: "D", label: "D (40–49%)", cls: "bg-orange-50 text-orange-700" },
  { g: "E", label: "E (below 40%)", cls: "bg-red-50 text-red-700" },
] as const;

// small checkbox dropdown; empty selection = All
const MultiSelect: React.FC<{
  label: string;
  options: { value: string; label: string }[];
  value: string[];
  onChange: (v: string[]) => void;
}> = ({ label, options, value, onChange }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const text =
    value.length === 0 ? `All ${label}` : value.length === 1 ? options.find((o) => o.value === value[0])?.label ?? label : `${value.length} ${label} selected`;
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="h-8 max-w-[180px] truncate rounded-lg border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
      >
        {text} ▾
      </button>
      {open && (
        <div className="absolute z-30 mt-1 max-h-64 min-w-[190px] overflow-y-auto rounded-lg border border-neutral-200 bg-white p-2 shadow-lg">
          <button type="button" className="mb-1 w-full rounded px-2 py-1 text-left text-xs font-bold text-primary hover:bg-neutral-50" onClick={() => onChange([])}>
            All {label}
          </button>
          {options.map((o) => (
            <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-neutral-50">
              <input type="checkbox" checked={value.includes(o.value)} onChange={() => toggle(o.value)} />
              {o.label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
};

export const SemCompare: React.FC<{
  cells?: SemCell[];
  options?: { centers: { id: string; name: string }[]; standards: string[] };
}> = ({ cells, options }) => {
  const [exams, setExams] = useState<string[]>([]);
  const [programs, setPrograms] = useState<string[]>([]);
  const [centers, setCenters] = useState<string[]>([]);
  const [stds, setStds] = useState<string[]>([]);
  const [view, setView] = useState<"graph" | "table">("graph");
  const [showGrades, setShowGrades] = useState(false); // off by default

  const filtered = useMemo(() => {
    const exSet = new Set(exams);
    return (cells ?? []).filter((c) => {
      if (exams.length && !exSet.has(c.exam)) return false;
      if (programs.length && !programs.includes(c.grp)) return false;
      if (centers.length && !centers.includes(c.centerId)) return false;
      if (stds.length && !stds.includes(c.std)) return false;
      return true;
    });
  }, [cells, exams, programs, centers, stds]);

  // Baseline vs Endline per subject
  const rows = useMemo(
    () =>
      SUBJECTS.map((sj) => {
        const acc = { baseline: { obt: 0, max: 0, n: 0 }, endline: { obt: 0, max: 0, n: 0 } };
        for (const c of filtered) {
          if (c.subject !== sj) continue;
          const a = c.exam.endsWith("b") ? acc.baseline : acc.endline;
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
          bStudents: acc.baseline.n,
          eStudents: acc.endline.n,
        };
      }),
    [filtered],
  );

  // grade-wise student counts, one table per exam
  const gradeTables = useMemo(() => {
    const byExam = new Map<string, Map<string, { A: number; B: number; C: number; D: number; E: number; n: number }>>();
    for (const c of filtered) {
      const m = byExam.get(c.exam) ?? new Map();
      const r = m.get(c.subject) ?? { A: 0, B: 0, C: 0, D: 0, E: 0, n: 0 };
      r.A += c.A; r.B += c.B; r.C += c.C; r.D += c.D; r.E += c.E; r.n += c.students;
      m.set(c.subject, r);
      byExam.set(c.exam, m);
    }
    const order = ["1b", "1e", "2b", "2e", "xb", "xe"];
    return order
      .filter((e) => byExam.has(e))
      .map((e) => ({ exam: e, rows: SUBJECTS.map((sj) => ({ subject: sj, ...(byExam.get(e)!.get(sj) ?? { A: 0, B: 0, C: 0, D: 0, E: 0, n: 0 }) })) }));
  }, [filtered]);

  const hasData = rows.some((r) => r.baseline !== null || r.endline !== null);
  const chart = rows.map((r) => ({ subject: r.subject, Baseline: r.baseline ?? 0, Endline: r.endline ?? 0 }));
  const pill = (active: boolean) => `px-3 py-1 text-xs font-bold ${active ? "bg-primary text-white" : "bg-white text-neutral-500"}`;
  const examText = exams.length === 0 ? "all exams" : EXAMS.filter((e) => exams.includes(e.code)).map((e) => e.label).join(" + ");

  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-neutral-900">Sem Baseline vs Sem Endline</h3>
          <p className="mt-1 text-[11px] font-medium text-neutral-400">
            Showing: {examText} · full academic year (June to May), not limited to the selected month
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MultiSelect label="exams" options={EXAMS.map((e) => ({ value: e.code, label: e.label }))} value={exams} onChange={setExams} />
          <MultiSelect label="programs" options={PROGRAMS.map((p) => ({ value: p.code, label: p.label }))} value={programs} onChange={setPrograms} />
          <MultiSelect label="centers" options={(options?.centers ?? []).map((c) => ({ value: c.id, label: c.name }))} value={centers} onChange={setCenters} />
          <MultiSelect label="std" options={(options?.standards ?? []).map((x) => ({ value: x, label: x }))} value={stds} onChange={setStds} />
          <div className="inline-flex overflow-hidden rounded-lg border border-neutral-200">
            <button type="button" className={pill(view === "graph")} onClick={() => setView("graph")}>Graph</button>
            <button type="button" className={pill(view === "table")} onClick={() => setView("table")}>Table</button>
          </div>
          <button
            type="button"
            onClick={() => setShowGrades((g) => !g)}
            className={`h-8 rounded-lg border px-3 text-xs font-bold ${showGrades ? "border-primary bg-primary text-white" : "border-neutral-200 bg-white text-neutral-600"}`}
          >
            Grades
          </button>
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
                  <td className="py-2 pr-3 text-neutral-500">{r.bStudents} / {r.eStudents}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showGrades && (
        <div className="mt-6 border-t border-neutral-100 pt-4">
          <h4 className="text-sm font-bold text-neutral-900">Grade-wise students</h4>
          <p className="mb-3 text-[11px] text-neutral-400">
            How many students got each grade, for the same filters. A = 80% and above, B = 60–79%, C = 50–59%, D = 40–49%, E = below 40%.
          </p>
          {gradeTables.length === 0 ? (
            <p className="text-sm text-neutral-500">No marks for this selection.</p>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {gradeTables.map((t) => (
                <div key={t.exam} className="overflow-x-auto rounded-xl border border-neutral-100 p-3">
                  <p className="mb-2 text-xs font-bold text-neutral-700">{EXAM_LABEL[t.exam]}</p>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-neutral-400">
                        <th className="py-1 pr-2">Subject</th>
                        {GRADES.map((g) => (
                          <th key={g.g} className="py-1 px-1 text-center">{g.g}</th>
                        ))}
                        <th className="py-1 pl-2 text-right">Students</th>
                      </tr>
                    </thead>
                    <tbody>
                      {t.rows.map((r) => (
                        <tr key={r.subject} className="border-t border-neutral-100">
                          <td className="py-1.5 pr-2 font-semibold text-neutral-800">{r.subject}</td>
                          {GRADES.map((g) => (
                            <td key={g.g} className="px-1 py-1 text-center">
                              <span className={`inline-block min-w-[28px] rounded px-1.5 py-0.5 font-bold ${g.cls}`}>{r[g.g]}</span>
                            </td>
                          ))}
                          <td className="py-1.5 pl-2 text-right text-neutral-500">{r.n}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
          <p className="mt-2 text-[10px] text-neutral-400">
            {GRADES.map((g) => g.label).join(" · ")}
          </p>
        </div>
      )}
    </div>
  );
};
