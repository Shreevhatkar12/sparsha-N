-- AlterEnum
-- New "field_supervisor" role (Animator / Field Supervisor): read-only
-- monitoring of their assigned centers (dashboard + exam report) and can
-- fill / view forms. No edit / delete rights anywhere.
ALTER TYPE "UserRole" ADD VALUE 'field_supervisor';
