import React from "react";

export type MeetingFilters = { centerId: string; programId: string; month: string; teacherId: string };
export const EMPTY_MEETING_FILTERS: MeetingFilters = { centerId: "", programId: "", month: "", teacherId: "" };

const monthOf = (d: string) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applyMeetingFilters(meetings: any[], f: MeetingFilters) {
  return meetings.filter((m) => {
    if (f.centerId && (m.centerId ?? m.center?.id) !== f.centerId) return false;
    if (f.programId && (m.programId ?? m.program?.id) !== f.programId) return false;
    if (f.teacherId && (m.createdBy ?? m.createdByUser?.id) !== f.teacherId) return false;
    if (f.month && monthOf(m.meetingDate) !== f.month) return false;
    return true;
  });
}

const cls = "h-9 rounded-lg border border-neutral-300 bg-white px-2 text-sm text-neutral-800";

// Center / Program / Month filters + the count of what is shown.
export const MeetingFilterBar: React.FC<{
  filters: MeetingFilters;
  onChange: (f: MeetingFilters) => void;
  centers: { id: string; name: string }[];
  programs: { id: string; name: string }[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  meetings: any[];
  summary: React.ReactNode;
}> = ({ filters, onChange, centers, programs, meetings, summary }) => {
  const teacherMap = new Map<string, string>();
  meetings.forEach((m) => {
    const id = m.createdBy ?? m.createdByUser?.id;
    if (id) teacherMap.set(id, m.createdByUser?.fullName || "Unknown");
  });
  const teachers = [...teacherMap.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const set = (patch: Partial<MeetingFilters>) => onChange({ ...filters, ...patch });
  const active = !!(filters.centerId || filters.programId || filters.month || filters.teacherId);
  return (
    <div className="px-4 py-3 border-b border-neutral-100 bg-neutral-50/60">
      <div className="flex flex-wrap items-center gap-2">
        <select className={cls} value={filters.centerId} onChange={(e) => set({ centerId: e.target.value })}>
          <option value="">All centers</option>
          {centers.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select className={cls} value={filters.programId} onChange={(e) => set({ programId: e.target.value })}>
          <option value="">All programs</option>
          {programs.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <select className={cls} value={filters.teacherId} onChange={(e) => set({ teacherId: e.target.value })}>
          <option value="">All teachers</option>
          {teachers.map(([id, name]) => (
            <option key={id} value={id}>{name}</option>
          ))}
        </select>
        <input type="month" className={cls} value={filters.month} onChange={(e) => set({ month: e.target.value })} title="Month" />
        {active && (
          <button type="button" className="text-xs font-semibold text-primary px-2" onClick={() => onChange(EMPTY_MEETING_FILTERS)}>
            Clear filters
          </button>
        )}
      </div>
      <p className="mt-2 text-xs font-medium text-neutral-600">{summary}</p>
    </div>
  );
};
