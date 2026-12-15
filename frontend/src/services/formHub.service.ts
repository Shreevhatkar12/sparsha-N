import api from './api';

export type HubForm = {
  id: string;
  name: string;
  source: 'kobo' | 'google';
  fillLink: string | null;
  count: number;
  thisMonth: number;
};

export type HubColumn = { key: string; label: string; type: string };
export type HubChoice = { name: string; label: string };

export type HubRow = {
  id: string;
  submittedAt: string;
  animatorName: string;
  animatorMatched: boolean;
  syncStatus: string;
  deleteRequested: boolean;
  answers: Record<string, string>;
};

export type HubTable = {
  form: { id: string; name: string; source: string };
  columns: HubColumn[];
  rows: HubRow[];
  total: number;
  page: number;
  totalPages: number;
  isAdmin: boolean;
  animators: { id: string; name: string; count: number }[];
  unmatched: number;
  deleteRequests: number;
};

export type HubFilters = {
  month?: string;
  from?: string;
  to?: string;
  animator?: string;
  q?: string;
  requests?: string;
};

export type HubDetail = {
  id: string;
  formId: string;
  formName: string;
  source: string;
  submittedAt: string;
  animatorName: string;
  animatorUserId: string | null;
  syncStatus: string;
  syncError: string;
  columns: (HubColumn & { choices?: HubChoice[] })[];
  values: Record<string, unknown>;
  shown: Record<string, string>;
  isAdmin: boolean;
  users: { id: string; fullName: string }[];
};

const clean = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));

export const listHubForms = () =>
  api.get<{ forms: HubForm[] }>('/form-hub/forms').then((r) => r.data.forms);

export const getHubTable = (formId: string, filters: HubFilters, page: number) =>
  api
    .get<HubTable>(`/form-hub/forms/${formId}/table`, { params: clean({ ...filters, page, limit: 30 }) })
    .then((r) => r.data);

export const getHubDetail = (sid: string) =>
  api.get<HubDetail>(`/form-hub/submissions/${sid}`).then((r) => r.data);

export const updateHubSubmission = (sid: string, answers: Record<string, unknown>) =>
  api
    .patch<{ changed: number; syncStatus: string; error?: string }>(`/form-hub/submissions/${sid}`, { answers })
    .then((r) => r.data);

export const assignHubAnimator = (sid: string, userId: string | null) =>
  api.patch(`/form-hub/submissions/${sid}/animator`, { userId }).then((r) => r.data);

export const syncHub = () =>
  api
    .post<{ success: boolean; message?: string; newSubmissions: number; forms: number; rematched: number }>('/form-hub/sync')
    .then((r) => r.data);

export const downloadHub = async (formId: string, filters: HubFilters, ids?: string[]) => {
  const res = await api.post<Blob>(
    `/form-hub/forms/${formId}/export`,
    { ...clean(filters), ...(ids?.length ? { ids } : {}) },
    { responseType: 'blob' },
  );
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'form-data.xlsx';
  a.click();
  URL.revokeObjectURL(url);
};

export const getGoogleInfo = () =>
  api.get<{ serviceAccountEmail: string | null }>('/form-hub/google/info').then((r) => r.data);

export const addGoogleForm = (b: { name: string; sheetUrl: string; fillLink?: string }) =>
  api.post<{ entries: number; questions: number }>('/form-hub/google', b).then((r) => r.data);

export const requestHubDelete = (sid: string) =>
  api.post(`/form-hub/submissions/${sid}/delete-request`).then((r) => r.data);

export const rejectHubDelete = (sid: string) =>
  api.post(`/form-hub/submissions/${sid}/delete-reject`).then((r) => r.data);

export const deleteHubEntry = (sid: string) =>
  api.delete(`/form-hub/submissions/${sid}`).then((r) => r.data);
