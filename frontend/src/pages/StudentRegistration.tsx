import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageWrapper } from '../components/layout/PageWrapper';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { LoadingSpinner } from '../components/ui/LoadingSpinner';
import { ErrorMessage } from '../components/ui/ErrorMessage';
import { ArrowLeft, Save } from 'lucide-react';
import { useAuthStore } from '../store/useAuthStore';
import { createStudent, getStudentById, updateStudent } from '../services/students.service';
import { listCenters, listPrograms } from '../services/centers.service';
import type { CenterSummary, ProgramSummary, Gender } from '../types';

export const StudentRegistration: React.FC = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.currentUser);
  const selectedCenterId = useAuthStore((s) => s.selectedCenterId);
  const isEditMode = Boolean(id);
  const isAdmin = ['super_admin', 'center_admin', 'tech_admin'].includes(currentUser?.role || '');
  // Only Super Admin / Tech Admin may reassign a student's Program/Center
  // from this screen once the student already exists. Checks both the
  // single `role` and the multi-role `roles[]` array, since some sessions
  // only populate one of the two.
  const myRoleSet = [currentUser?.role, ...(currentUser?.roles || [])].filter(Boolean) as string[];
  const canReassignCenter = myRoleSet.includes('super_admin') || myRoleSet.includes('tech_admin');
  const defaultCenter = !isAdmin && selectedCenterId ? selectedCenterId : '';

  const [loading, setLoading] = useState(isEditMode);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [centers, setCenters] = useState<CenterSummary[]>([]);
  const [programs, setPrograms] = useState<ProgramSummary[]>([]);

  const [formData, setFormData] = useState({
    fullName: '',
    rollNumber: '',
    dob: '',
    gender: '' as '' | Gender,
    guardianName: '',
    guardianPhone: '',
    aadharNumber: '',
    standard: '',
    centerId: defaultCenter,
    programId: '',
    enrollmentDate: new Date().toISOString().split('T')[0],
    stream: '',
    post12thChoice: '',
    collegeName: '',
    educationDiscontinued: false,
  });
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [aadharError, setAadharError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const isTeacher = currentUser?.role === 'teacher' || currentUser?.role === 'staff';
    (async () => {
      try {
        const [c, p] = await Promise.all([listCenters(), listPrograms()]);
        if (!alive) return;
        let filteredCenters = c;
        if (isTeacher && currentUser?.centerIds?.length) {
          filteredCenters = c.filter((center: any) =>
            currentUser.centerIds.includes(center.id)
          );
        }
        setCenters(filteredCenters);
        setPrograms(p);
        if (filteredCenters.length === 1 && !formData.centerId) {
          setFormData(prev => ({ ...prev, centerId: filteredCenters[0].id }));
        }
      } catch (err) {
        if (alive) setError('Could not load centers or programs.');
      }
    })();
    return () => { alive = false; };
  }, [currentUser?.centerIds]);

  useEffect(() => {
    if (!isEditMode || !id) return;
    let alive = true;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const s = await getStudentById(id);
        if (!alive) return;
        setFormData({
          fullName: s.fullName,
          rollNumber: s.rollNumber || '',
          dob: s.dob ? String(s.dob).slice(0, 10) : '',
          gender: (s.gender as Gender) || '',
          guardianName: s.guardianName || '',
          guardianPhone: s.guardianPhone || '',
          aadharNumber: (s as any).aadharNumber || '',
          standard: (s as any).standard || '',
          centerId: s.centerId,
          programId: s.programId,
          enrollmentDate: s.enrollmentDate ? String(s.enrollmentDate).slice(0, 10) : new Date().toISOString().split('T')[0],
          stream: (s as any).stream || '',
          post12thChoice: (s as any).post12thChoice || '',
          collegeName: (s as any).collegeName || '',
          educationDiscontinued: (s as any).educationDiscontinued || false,
        });
      } catch {
        if (alive) setError('Student not found.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [id, isEditMode]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    if (type === 'checkbox') {
      setFormData((prev) => ({ ...prev, [name]: (e.target as HTMLInputElement).checked }));
      return;
    }
    setFormData((prev) => ({ ...prev, [name]: value }));

    if (name === 'guardianPhone') {
      if (value && !/^\d{10}$/.test(value)) {
        setPhoneError('Phone must be exactly 10 digits');
      } else {
        setPhoneError(null);
      }
    }

    if (name === 'aadharNumber') {
      if (value && !/^\d{12}$/.test(value)) {
        setAadharError('Aadhar must be exactly 12 digits');
      } else {
        setAadharError(null);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.guardianPhone && !/^\d{10}$/.test(formData.guardianPhone)) {
      setPhoneError('Phone must be exactly 10 digits');
      return;
    }
    if (!formData.gender) {
      setError('Please select gender (Male / Female / Other).');
      return;
    }
    if (!formData.standard) {
      setError('Please select the Standard / Class.');
      return;
    }
    if (!formData.guardianName.trim()) {
      setError('Please enter the Guardian Name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (isEditMode && id) {
        await updateStudent(id, {
          fullName: formData.fullName,
          rollNumber: formData.rollNumber || undefined,
          dob: formData.dob || undefined,
          gender: formData.gender || undefined,
          guardianName: formData.guardianName || undefined,
          guardianPhone: formData.guardianPhone || undefined,
          aadharNumber: formData.aadharNumber || null,
          standard: formData.standard || null,
          stream: formData.stream || undefined,
          post12thChoice: formData.post12thChoice || undefined,
          collegeName: formData.collegeName || undefined,
          educationDiscontinued: formData.educationDiscontinued,
          ...(canReassignCenter ? { centerId: formData.centerId, programId: formData.programId } : {}),
        } as any);
        navigate(`/students/${id}`);
      } else {
        await createStudent({
          fullName: formData.fullName,
          rollNumber: formData.rollNumber || undefined,
          centerId: formData.centerId,
          programId: formData.programId,
          dob: formData.dob || undefined,
          gender: formData.gender || undefined,
          guardianName: formData.guardianName || undefined,
          guardianPhone: formData.guardianPhone || undefined,
          aadharNumber: formData.aadharNumber || null,
          standard: formData.standard || null,
          stream: formData.stream || undefined,
          post12thChoice: formData.post12thChoice || undefined,
          collegeName: formData.collegeName || undefined,
          educationDiscontinued: formData.educationDiscontinued,
        } as any);
        navigate('/students');
      }
    } catch {
      setError('Save failed. Check required fields and try again.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <PageWrapper title={isEditMode ? 'Edit Student' : 'Register Student'}>
        <LoadingSpinner />
      </PageWrapper>
    );
  }

  return (
    <PageWrapper
      title={isEditMode ? 'Edit Student Profile' : 'Register New Student'}
      actions={
        <Button variant="ghost" onClick={() => navigate(-1)} className="text-neutral-600 bg-white">
          <ArrowLeft size={20} className="mr-2" /> Back
        </Button>
      }
    >
      {error && (
        <div className="mb-4">
          <ErrorMessage message={error} />
        </div>
      )}

      <form onSubmit={handleSubmit} className="max-w-4xl mx-auto">
        <Card className="mb-6">
          <h2 className="text-lg font-semibold text-neutral-900 mb-4 border-b border-neutral-100 pb-3">
            Personal Details
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Full Name"
              name="fullName"
              placeholder="Student full name"
              value={formData.fullName}
              onChange={handleChange}
              required
            />
            <Input
              label="Roll Number"
              name="rollNumber"
              placeholder="E.g. R-101"
              value={formData.rollNumber}
              onChange={handleChange}
            />
            <Input
              label="Date of Birth"
              name="dob"
              type="date"
              value={formData.dob}
              onChange={handleChange}
            />
            <div className="flex flex-col gap-1.5 touch-manipulation">
              <label className="text-xs uppercase tracking-wide text-neutral-600 font-medium">Gender *</label>
              <select
                name="gender"
                value={formData.gender}
                onChange={handleChange}
                required
                className="flex h-12 md:h-11 w-full rounded-lg border border-neutral-300 bg-white px-4 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-primary"
              >
                <option value="">Select gender…</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <Input
                label="Aadhar Card Number"
                name="aadharNumber"
                type="text"
                placeholder="12-digit Aadhar number"
                maxLength={12}
                value={formData.aadharNumber}
                onChange={handleChange}
              />
              {aadharError && (
                <p className="text-xs text-red-500 mt-1">{aadharError}</p>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs uppercase tracking-wide text-neutral-600 font-medium">
                Standard / Class <span className="text-red-600">*</span>
              </label>
              <select
                name="standard"
                required
                value={formData.standard}
                onChange={handleChange}
                className="flex h-12 md:h-11 w-full rounded-lg border border-neutral-300 bg-white px-4 text-sm"
              >
                <option value="">Select Standard</option>
                <option value="Jr KG">Jr KG</option>
                <option value="Sr KG">Sr KG</option>
                <option value="1st">1st</option>
                <option value="2nd">2nd</option>
                <option value="3rd">3rd</option>
                <option value="4th">4th</option>
                <option value="5th">5th</option>
                <option value="6th">6th</option>
                <option value="7th">7th</option>
                <option value="8th">8th</option>
                <option value="9th">9th</option>
                <option value="10th">10th</option>
                <option value="11th">11th</option>
                <option value="12th">12th</option>
              </select>
            </div>
          </div>
        </Card>

        <Card className="mb-6">
          <h2 className="text-lg font-semibold text-neutral-900 mb-4 border-b border-neutral-100 pb-3">
            Guardian
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Guardian Name"
              name="guardianName"
              value={formData.guardianName}
              onChange={handleChange}
              required
            />
            <div>
              <Input
                label="Guardian Phone"
                name="guardianPhone"
                type="tel"
                placeholder="10-digit number"
                maxLength={10}
                value={formData.guardianPhone}
                onChange={handleChange}
              />
              {phoneError && (
                <p className="text-xs text-red-500 mt-1">{phoneError}</p>
              )}
            </div>
          </div>
        </Card>

        <Card className="mb-6">
          <h2 className="text-lg font-semibold text-neutral-900 mb-4 border-b border-neutral-100 pb-3">
            Career Tracking
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs uppercase tracking-wide text-neutral-600 font-medium">Stream</label>
              <input
                type="text"
                list="stream-options"
                name="stream"
                value={formData.stream}
                onChange={handleChange}
                placeholder="e.g. Science, Commerce, Arts"
                className="flex h-12 md:h-11 w-full rounded-lg border border-neutral-300 bg-white px-4 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
              />
              <datalist id="stream-options">
                <option value="Science" />
                <option value="Commerce" />
                <option value="Arts" />
                <option value="Vocational" />
              </datalist>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs uppercase tracking-wide text-neutral-600 font-medium">Post-12th Choice</label>
              <input
                type="text"
                list="post12th-options"
                name="post12thChoice"
                value={formData.post12thChoice}
                onChange={handleChange}
                placeholder="e.g. Engineering, Medical, Degree"
                className="flex h-12 md:h-11 w-full rounded-lg border border-neutral-300 bg-white px-4 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
              />
              <datalist id="post12th-options">
                <option value="Engineering" />
                <option value="Medical" />
                <option value="Degree College" />
                <option value="Diploma" />
                <option value="Work" />
              </datalist>
            </div>
            <Input
              label="College Name"
              name="collegeName"
              placeholder="e.g. IIT Bombay"
              value={formData.collegeName}
              onChange={handleChange}
            />
            <div className="flex items-center mt-6">
              <label className="flex items-center gap-2 text-sm font-medium text-neutral-700 cursor-pointer">
                <input
                  type="checkbox"
                  name="educationDiscontinued"
                  checked={formData.educationDiscontinued}
                  onChange={handleChange}
                  className="rounded border-neutral-300 text-red-500 focus:ring-red-500 h-4 w-4"
                />
                Education Discontinued
              </label>
            </div>
          </div>
        </Card>

        <Card className="mb-8">
          <h2 className="text-lg font-semibold text-neutral-900 mb-4 border-b border-neutral-100 pb-3">
            Program Enrollment
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs uppercase tracking-wide text-neutral-600 font-medium">
                Program <span className="text-red-500">*</span>
              </label>
              <select
                name="programId"
                required
                disabled={isEditMode && !canReassignCenter}
                value={formData.programId}
                onChange={handleChange}
                className="flex h-12 md:h-11 w-full rounded-lg border border-neutral-300 bg-white px-4 text-sm disabled:opacity-75 disabled:bg-neutral-100"
              >
                <option value="" disabled>Select program…</option>
                {programs.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
                ))}
              </select>
              {isEditMode && canReassignCenter && (
                <p className="text-[11px] text-amber-600">Changing this moves the student going forward — their past attendance/exam history stays exactly as recorded.</p>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs uppercase tracking-wide text-neutral-600 font-medium">
                Center <span className="text-red-500">*</span>
              </label>
              <select
                name="centerId"
                required
                disabled={isEditMode && !canReassignCenter}
                value={formData.centerId}
                onChange={handleChange}
                className="flex h-12 md:h-11 w-full rounded-lg border border-neutral-300 bg-white px-4 text-sm disabled:opacity-75 disabled:bg-neutral-100"
              >
                <option value="" disabled>Select center…</option>
                {Array.isArray(centers) && centers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              {isEditMode && !canReassignCenter && (
                <p className="text-[11px] text-neutral-400">Only Super Admin / Tech Admin can change this once a student is registered.</p>
              )}
            </div>
          </div>
        </Card>

        <div className="flex justify-end gap-3 pb-8">
          <Button variant="secondary" type="button" onClick={() => navigate('/students')} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" isLoading={saving}>
            <Save size={18} className="mr-2" />
            Save
          </Button>
        </div>
      </form>
    </PageWrapper>
  );
};
