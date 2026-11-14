import api from './api';
import type { UserRole } from '../types';

export type UserAdminItem = {
  id: string;
  email: string;
  fullName: string;
  phone?: string | null;
  role: UserRole;
  roles?: UserRole[];
  isActive: boolean;
  createdAt: string;
};

export type UsersListResponse = {
  users: UserAdminItem[];
  total: number;
  page: number;
  totalPages: number;
};

export type CreateUserPayload = {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  centerIds: string[];
  role: UserRole;
  roles?: UserRole[];
};

export type UpdateUserPayload = {
  fullName?: string;
  phone?: string;
  role?: UserRole;
  roles?: UserRole[];
  isActive?: boolean;
};

export type CenterProgramAssignment = {
  centerId: string;
  programId?: string | null;
};

export type ReassignUserPayload = {
  fullName: string;
  phone?: string;
  password: string;
  role: UserRole;
  roles?: UserRole[];
  centerIds: string[];
};

export const listUsers = (params?: {
  page?: number;
  limit?: number;
  search?: string;
  role?: UserRole;
  isActive?: boolean;
}) => api.get<UsersListResponse>('/users', { params }).then((r) => r.data);

export const createUser = (payload: CreateUserPayload) =>
  api.post<UserAdminItem>('/users', payload).then((r) => r.data);

export const updateUser = (userId: string, payload: UpdateUserPayload) =>
  api.put<UserAdminItem>(`/users/${userId}`, payload).then((r) => r.data);

export const resetUserPassword = (userId: string, newPassword: string) =>
  api.post<{ success: boolean }>(`/users/${userId}/reset-password`, { newPassword }).then((r) => r.data);

export const deactivateUser = (userId: string) =>
  api.delete<UserAdminItem>(`/users/${userId}`).then((r) => r.data);

export const updateUserCenters = (userId: string, assignments: CenterProgramAssignment[]) =>
  api.put(`/users/${userId}/centers`, { assignments }).then((r) => r.data);

export const deleteUser = (userId: string) =>
  api.delete(`/users/${userId}/permanent`).then((r) => r.data);

// Reuses an inactive login (e.g. a volunteer ID) for a new person. Same
// email/ID stays, name/phone/password/roles/centers get overwritten, and all
// history already tied to this userId (attendance, activities, etc.) is
// left untouched.
export const reassignUser = (userId: string, payload: ReassignUserPayload) =>
  api.post<UserAdminItem>(`/users/${userId}/reassign`, payload).then((r) => r.data);

// ─────────── Move a teacher's students to a new teacher ───────────
export type TransferPayload = {
  fromTeacherId: string;
  toTeacherId?: string;
  centerId?: string;
  programId?: string;
  standard?: string;
};
export type TransferPreview = {
  count: number;
  sample: Array<{ name: string; standard: string; center: string; program: string }>;
};
export const previewStudentTransfer = (payload: TransferPayload) =>
  api.post<TransferPreview>('/users/transfer-students/preview', payload).then((r) => r.data);
export const transferStudents = (payload: TransferPayload) =>
  api.post<{ moved: number; from: string; to: string }>('/users/transfer-students', payload).then((r) => r.data);
