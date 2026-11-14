import React, { useState } from 'react';
import { Button } from '../ui/Button';
import { previewStudentTransfer, transferStudents, type TransferPreview } from '../../services/users.service';

type Opt = { id: string; name: string };
const STANDARDS = ['KG', 'Sr KG', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th', '11th', '12th'];

// Admin tool: move a leaving teacher's students (all, or filtered by
// center / program / standard) to a new teacher.
export const TransferStudentsModal: React.FC<{
  from: Opt;
  teachers: Opt[];
  centers: Opt[];
  programs: Opt[];
  onClose: () => void;
  onDone: () => void;
}> = ({ from, teachers, centers, programs, onClose, onDone }) => {
  const [toId, setToId] = useState('');
  const [centerId, setCenterId] = useState('');
  const [programId, setProgramId] = useState('');
  const [standard, setStandard] = useState('');
  const [preview, setPreview] = useState<TransferPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const payload = () => ({
    fromTeacherId: from.id,
    toTeacherId: toId || undefined,
    centerId: centerId || undefined,
    programId: programId || undefined,
    standard: standard || undefined,
  });
  const reset = () => {
    setPreview(null);
    setMsg(null);
  };
  const sel = 'w-full h-10 rounded-lg border border-neutral-300 px-2 text-sm bg-white';

  const doPreview = async () => {
    setBusy(true);
    setMsg(null);
    try {
      setPreview(await previewStudentTransfer(payload()));
    } catch {
      setMsg({ ok: false, text: 'Could not load the student list.' });
    } finally {
      setBusy(false);
    }
  };

  const doTransfer = async () => {
    if (!toId) {
      setMsg({ ok: false, text: 'Select the new teacher first.' });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const r = await transferStudents(payload());
      setMsg({ ok: true, text: `${r.moved} students moved from ${r.from} to ${r.to}.` });
      setPreview(null);
      onDone();
    } catch (e: unknown) {
      const m = (e as { response?: { data?: { message?: string; error?: string } } })?.response?.data;
      setMsg({ ok: false, text: m?.message || m?.error || 'Transfer failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-neutral-900/50" onClick={onClose} />
      <div className="relative z-10 w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto">
        <h2 className="text-lg font-semibold text-neutral-900">Transfer students from {from.name}</h2>
        <p className="mt-1 text-xs text-neutral-500">
          Moves the students to the new teacher. Attendance and exam history stay as they are.
        </p>

        <div className="mt-4 space-y-3">
          <div>
            <label className="text-xs font-semibold text-neutral-500">New teacher</label>
            <select className={sel} value={toId} onChange={(e) => { setToId(e.target.value); reset(); }}>
              <option value="">Select teacher…</option>
              {teachers.filter((t) => t.id !== from.id).map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
          <p className="text-xs font-semibold text-neutral-500">Which students? (leave all as "All" to move everyone)</p>
          <div className="grid grid-cols-3 gap-2">
            <select className={sel} value={centerId} onChange={(e) => { setCenterId(e.target.value); reset(); }}>
              <option value="">All centers</option>
              {centers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select className={sel} value={programId} onChange={(e) => { setProgramId(e.target.value); reset(); }}>
              <option value="">All programs</option>
              {programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select className={sel} value={standard} onChange={(e) => { setStandard(e.target.value); reset(); }}>
              <option value="">All std</option>
              {STANDARDS.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </div>
        </div>

        {preview && (
          <div className="mt-4 rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm">
            <p className="font-bold text-neutral-800">{preview.count} students will be moved</p>
            {preview.sample.map((s, i) => (
              <p key={i} className="text-xs text-neutral-600">
                {s.name} · {s.standard} · {s.center} · {s.program}
              </p>
            ))}
            {preview.count > preview.sample.length && (
              <p className="text-xs text-neutral-400">…and {preview.count - preview.sample.length} more</p>
            )}
          </div>
        )}
        {msg && <p className={`mt-3 text-sm ${msg.ok ? 'text-green-700' : 'text-red-600'}`}>{msg.text}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Close</Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void doPreview()}>Preview</Button>
          <Button type="button" variant="primary" disabled={busy || !preview || preview.count === 0 || !toId} onClick={() => void doTransfer()}>
            Confirm transfer
          </Button>
        </div>
      </div>
    </div>
  );
};
