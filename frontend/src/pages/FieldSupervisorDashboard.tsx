import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Download, GraduationCap, Users, Activity, Building2 } from 'lucide-react';
import { PageWrapper } from '../components/layout/PageWrapper';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { LoadingSpinner } from '../components/ui/LoadingSpinner';
import { ErrorMessage } from '../components/ui/ErrorMessage';
import { AdminAnalytics } from '../components/dashboard/AdminAnalytics';
import { ExamReport } from '../components/exams/ExamReport';
import { getReportsDashboard, exportReportsCsv } from '../services/reports.service';
import { listCenters, listPrograms } from '../services/centers.service';
import type { CenterSummary, ProgramSummary } from '../types';

// ----------------------------------------------------------------------
// Animator / Field Supervisor dashboard — READ-ONLY.
// Everything here is scoped by the backend to the supervisor's assigned
// centers (user.centerIds). Same data and filters (center, program, std,
// grade, period) the admin sees, but with no edit / delete / add actions.
// ----------------------------------------------------------------------

type CenterRow = { centerId: string; name: string; studentCount: number; attendanceRate: number };
type ProgramRow = { programId: string; name: string; studentCount: number };

export const FieldSupervisorDashboard: React.FC = () => {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [centers, setCenters] = useState<CenterSummary[]>([]);
  const [programs, setPrograms] = useState<ProgramSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [examOpen, setExamOpen] = useState(true);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [d, c, p] = await Promise.all([getReportsDashboard(), listCenters(), listPrograms()]);
        if (!alive) return;
        setData(d as Record<string, unknown>);
        setCenters(c);
        setPrograms(p);
      } catch {
        if (alive) setError('Failed to load dashboard.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const blob = await exportReportsCsv();
      const url = URL.createObjectURL(blob as Blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'my-centers-students.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      alert('Download failed.');
    } finally {
      setDownloading(false);
    }
  };

  const centerRows = (data?.centerBreakdown as CenterRow[] | undefined) ?? [];
  const programRows = (data?.programBreakdown as ProgramRow[] | undefined) ?? [];

  return (
    <PageWrapper
      title="Field Supervisor Dashboard"
      actions={
        <Button variant="secondary" size="sm" onClick={handleDownload} isLoading={downloading}>
          <Download size={16} className="mr-2" />
          Download Students (CSV)
        </Button>
      }
    >
      {loading ? (
        <LoadingSpinner />
      ) : error ? (
        <ErrorMessage message={error} />
      ) : (
        <>
          {centers.length > 0 && (
            <p className="text-xs text-neutral-500 mb-4">
              Your centers: <span className="font-bold text-neutral-700">{centers.map((c) => c.name).join(', ')}</span> · view only
            </p>
          )}

          {/* KPI tiles */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            {[
              { label: 'Total Students', value: Number(data?.totalStudents ?? 0), icon: <Users size={20} />, tint: 'text-blue-600 bg-blue-500/10' },
              { label: 'Attendance Rate', value: `${Number(data?.overallAttendanceRate ?? 0)}%`, icon: <Activity size={20} />, tint: 'text-emerald-600 bg-emerald-500/10' },
              { label: 'My Centers', value: Number(data?.totalCenters ?? centers.length), icon: <Building2 size={20} />, tint: 'text-indigo-600 bg-indigo-500/10' },
              { label: 'Programs', value: programRows.length, icon: <GraduationCap size={20} />, tint: 'text-amber-600 bg-amber-500/10' },
            ].map((k) => (
              <Card key={k.label} className="border-none shadow-sm">
                <div className="flex items-center gap-3 mb-2">
                  <div className={`p-2 rounded-lg ${k.tint}`}>{k.icon}</div>
                  <span className="text-neutral-500 font-bold text-[11px] uppercase tracking-wider">{k.label}</span>
                </div>
                <p className="text-3xl font-black text-neutral-900">{k.value}</p>
              </Card>
            ))}
          </div>

          {/* Center-wise + Program-wise summary */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
            <Card className="border-none shadow-sm">
              <h3 className="font-bold text-neutral-900 mb-4 flex items-center gap-2">
                <Building2 size={18} className="text-primary" />
                Center-wise Students &amp; Attendance
              </h3>
              {centerRows.length === 0 ? (
                <p className="text-sm text-neutral-400">No centers assigned yet.</p>
              ) : (
                <ul className="space-y-4">
                  {centerRows.map((c) => (
                    <li key={c.centerId}>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-sm font-bold text-neutral-700">{c.name}</span>
                        <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-tighter">
                          {c.studentCount} Students
                        </span>
                      </div>
                      <div className="w-full bg-neutral-100 h-1.5 rounded-full overflow-hidden">
                        <div className="bg-primary h-full rounded-full" style={{ width: `${c.attendanceRate}%` }} />
                      </div>
                      <p className="text-[10px] text-right mt-1 font-bold text-neutral-500">{c.attendanceRate}% Attendance</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="border-none shadow-sm">
              <h3 className="font-bold text-neutral-900 mb-4 flex items-center gap-2">
                <GraduationCap size={18} className="text-primary" />
                Program-wise Students
              </h3>
              {programRows.length === 0 ? (
                <p className="text-sm text-neutral-400">No students yet.</p>
              ) : (
                <div className="space-y-3">
                  {programRows.map((p) => (
                    <div key={p.programId} className="flex items-center justify-between p-3 bg-neutral-50 rounded-xl border border-neutral-100">
                      <span className="text-sm font-bold text-neutral-700">{p.name}</span>
                      <span className="px-3 py-1 bg-white rounded-full border border-neutral-200 text-xs font-black text-primary">
                        {p.studentCount}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Full analytics with filters (center / program / std / grade / period) */}
          <AdminAnalytics />

          {/* Exam report — same as admin's "Results / Report", view only */}
          <Card className="border-none shadow-sm mt-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-neutral-900">Exam Report</h3>
                <p className="text-[11px] text-neutral-400 font-medium mt-1">
                  Results of your centers — view, filter, compare and download (PDF). No editing.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExamOpen((v) => !v)}
                aria-expanded={examOpen}
                className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-xs font-bold text-neutral-600 hover:bg-neutral-50"
              >
                {examOpen ? (
                  <>
                    <ChevronUp size={14} /> Collapse
                  </>
                ) : (
                  <>
                    <ChevronDown size={14} /> Expand
                  </>
                )}
              </button>
            </div>
            {examOpen && (
              <div className="mt-4">
                <ExamReport centers={centers} programs={programs} canDelete={false} readOnly onEdit={() => undefined} />
              </div>
            )}
          </Card>
        </>
      )}
    </PageWrapper>
  );
};
