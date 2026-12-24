const crypto = require('crypto');
const defaultPrisma = require('../prisma');

let isEnsured = false;

const DEFAULT_DEPARTMENTS = [
  { name: 'Management', code: 'MGMT', description: 'Executive leadership and administration' },
  { name: 'Production', code: 'PROD', description: 'Manufacturing floor and shift operations' },
  { name: 'Quality / Lab', code: 'LAB', description: 'Lab testing, QA and quality control' },
  { name: 'Purchase & Procurement', code: 'PUR', description: 'Raw material purchasing and vendor management' },
  { name: 'Stores & GRN', code: 'STR', description: 'Warehouse, GRN receiving and inventory control' },
  { name: 'Sales & CRM', code: 'SLS', description: 'Sales orders, billing and customer management' },
  { name: 'Logistics & Dispatch', code: 'LOG', description: 'Delivery and dispatch operations' },
  { name: 'Finance & Accounts', code: 'FIN', description: 'Accounting, GST, payables and receivables' },
  { name: 'Human Resources', code: 'HR', description: 'People operations, onboarding and attendance' },
  { name: 'Maintenance', code: 'MNT', description: 'Plant equipment and asset maintenance' },
];

const DEFAULT_SHIFTS = [
  {
    name: 'General',
    code: 'GEN',
    start_time: '09:00',
    end_time: '18:00',
    grace_minutes: 15,
    break_minutes: 60,
    half_day_hours: 4,
    full_day_hours: 8,
    weekly_off_days: '[0,6]',
    color: '#4F46E5',
    is_default: true,
    description: 'Standard day shift (9:00 AM - 6:00 PM)',
  },
  {
    name: 'Morning',
    code: 'MRN',
    start_time: '06:00',
    end_time: '14:00',
    grace_minutes: 15,
    break_minutes: 30,
    half_day_hours: 4,
    full_day_hours: 7.5,
    weekly_off_days: '[0]',
    color: '#0EA5E9',
    is_default: false,
    description: 'Factory morning shift (6:00 AM - 2:00 PM)',
  },
  {
    name: 'Evening',
    code: 'EVE',
    start_time: '14:00',
    end_time: '22:00',
    grace_minutes: 15,
    break_minutes: 30,
    half_day_hours: 4,
    full_day_hours: 7.5,
    weekly_off_days: '[0]',
    color: '#F59E0B',
    is_default: false,
    description: 'Factory afternoon/evening shift (2:00 PM - 10:00 PM)',
  },
  {
    name: 'Night',
    code: 'NGT',
    start_time: '22:00',
    end_time: '06:00',
    grace_minutes: 15,
    break_minutes: 30,
    half_day_hours: 4,
    full_day_hours: 7.5,
    weekly_off_days: '[0]',
    color: '#7C3AED',
    is_default: false,
    description: 'Factory night shift (10:00 PM - 6:00 AM)',
  },
];

const DEFAULT_LEAVE_TYPES = [
  { code: 'CL', name: 'Casual Leave', annual_quota: 12, is_paid: true, allow_carry_forward: false, max_carry_forward: 0, color: '#3B82F6', icon: 'sunrise', sort_order: 1, description: 'Personal or unforeseen short-notice leave' },
  { code: 'EL', name: 'Earned Leave', annual_quota: 12, is_paid: true, allow_carry_forward: true, max_carry_forward: 12, color: '#10B981', icon: 'timer', sort_order: 2, description: 'Privilege/annual earned leave accrued over service' },
  { code: 'LWP', name: 'Leave Without Pay', annual_quota: 0, is_paid: false, allow_carry_forward: false, max_carry_forward: 0, color: '#EF4444', icon: 'alert', sort_order: 3, description: 'Unpaid approved absence beyond paid quota' },
  { code: 'PL', name: 'Paternity Leave', annual_quota: 0, is_paid: true, allow_carry_forward: false, max_carry_forward: 0, color: '#F97316', icon: 'heart', sort_order: 4, description: 'Parental leave allocation configured per policy' },
  { code: 'SAB', name: 'Sabbatical Leave', annual_quota: 0, is_paid: false, allow_carry_forward: false, max_carry_forward: 0, color: '#EAB308', icon: 'refresh', sort_order: 5, description: 'Extended career break or study leave' },
  { code: 'SL', name: 'Sick Leave', annual_quota: 12, is_paid: true, allow_carry_forward: false, max_carry_forward: 0, color: '#8B5CF6', icon: 'stethoscope', sort_order: 6, description: 'Medical recovery and health appointments' },
];

const ROLE_TO_DEPT = {
  MAIN_MASTER: 'Management',
  SUPERVISOR: 'Production',
  PRODUCTION_STAFF: 'Production',
  LAB_ASSISTANT: 'Quality / Lab',
  PURCHASE_ACCOUNTANT: 'Finance & Accounts',
  MATERIALS_RECEIVER: 'Stores & GRN',
  SALES_TEAM: 'Sales & CRM',
  DELIVERY_STAFF: 'Logistics & Dispatch',
};

const ROLE_TO_DESIGNATION = {
  MAIN_MASTER: 'Managing Director / Admin',
  SUPERVISOR: 'Plant Supervisor',
  PRODUCTION_STAFF: 'Production Operator',
  LAB_ASSISTANT: 'Lab & QC Analyst',
  PURCHASE_ACCOUNTANT: 'Purchase & Accounts Officer',
  MATERIALS_RECEIVER: 'Stores & GRN Executive',
  SALES_TEAM: 'Sales Executive',
  DELIVERY_STAFF: 'Dispatch & Delivery Executive',
};

const DEFAULT_ONBOARDING_TASKS = [
  { title: 'Collect Government ID Proof (Aadhaar / PAN)', category: 'DOCUMENTATION', sort_order: 1 },
  { title: 'Verify Bank Account & Cancelled Cheque / Passbook', category: 'PAYROLL', sort_order: 2 },
  { title: 'Signed Offer Letter / Appointment Order', category: 'DOCUMENTATION', sort_order: 3 },
  { title: 'Safety & Floor Induction Briefing', category: 'COMPLIANCE', sort_order: 4 },
  { title: 'Issue ID Badge, Uniform & PPE Kit', category: 'ASSETS', sort_order: 5 },
  { title: 'Assign Shift Schedule & Reporting Manager', category: 'OPERATIONS', sort_order: 6 },
  { title: 'ERP Login / Attendance Kiosk Setup', category: 'IT_ACCESS', sort_order: 7 },
  { title: 'Biometric / Attendance Enrollment', category: 'OPERATIONS', sort_order: 8 },
  { title: 'HR Policy & Code of Conduct Acknowledgement', category: 'COMPLIANCE', sort_order: 9 },
];

async function ensureHrmSchema(prisma = defaultPrisma, force = false) {
  if (isEnsured && !force) return { applied: 0, errors: [] };

  const statements = [
    // 1. Create HRM core tables
    `CREATE TABLE IF NOT EXISTS "hrm_departments" (
      "id" TEXT PRIMARY KEY,
      "name" TEXT NOT NULL UNIQUE,
      "code" TEXT UNIQUE,
      "head_user_id" TEXT,
      "description" TEXT,
      "is_active" BOOLEAN NOT NULL DEFAULT true,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,

    `CREATE TABLE IF NOT EXISTS "hrm_designations" (
      "id" TEXT PRIMARY KEY,
      "title" TEXT NOT NULL,
      "department_id" TEXT REFERENCES "hrm_departments"("id") ON DELETE SET NULL,
      "grade" TEXT,
      "description" TEXT,
      "is_active" BOOLEAN NOT NULL DEFAULT true,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE ("title", "department_id")
    );`,

    `CREATE TABLE IF NOT EXISTS "hrm_shifts" (
      "id" TEXT PRIMARY KEY,
      "name" TEXT NOT NULL UNIQUE,
      "code" TEXT NOT NULL UNIQUE,
      "start_time" TEXT NOT NULL DEFAULT '09:00',
      "end_time" TEXT NOT NULL DEFAULT '18:00',
      "grace_minutes" INTEGER NOT NULL DEFAULT 15,
      "break_minutes" INTEGER NOT NULL DEFAULT 60,
      "half_day_hours" DOUBLE PRECISION NOT NULL DEFAULT 4,
      "full_day_hours" DOUBLE PRECISION NOT NULL DEFAULT 8,
      "weekly_off_days" JSONB NOT NULL DEFAULT '[0,6]'::jsonb,
      "color" TEXT NOT NULL DEFAULT '#4F46E5',
      "is_default" BOOLEAN NOT NULL DEFAULT false,
      "is_active" BOOLEAN NOT NULL DEFAULT true,
      "description" TEXT,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,

    // 2. Extend AttendanceLog additively (nullable columns so existing attendance API stays 100% intact)
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "shift_id" TEXT REFERENCES "hrm_shifts"("id") ON DELETE SET NULL;`,
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "shift_name" TEXT;`,
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "work_date" TEXT;`,
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "check_in_lat" DOUBLE PRECISION;`,
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "check_in_lng" DOUBLE PRECISION;`,
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "check_in_location" TEXT;`,
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "check_in_accuracy" DOUBLE PRECISION;`,
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "check_out_lat" DOUBLE PRECISION;`,
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "check_out_lng" DOUBLE PRECISION;`,
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "check_out_location" TEXT;`,
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "check_out_accuracy" DOUBLE PRECISION;`,
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "work_mode" TEXT DEFAULT 'OFFICE';`,
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'PRESENT';`,
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "late_minutes" INTEGER DEFAULT 0;`,
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "overtime_minutes" INTEGER DEFAULT 0;`,
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "source" TEXT DEFAULT 'WEB';`,
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "check_in_note" TEXT;`,
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "regularized" BOOLEAN NOT NULL DEFAULT false;`,
    `ALTER TABLE "AttendanceLog" ADD COLUMN IF NOT EXISTS "regularized_by" TEXT;`,
    `CREATE INDEX IF NOT EXISTS "AttendanceLog_work_date_idx" ON "AttendanceLog"("work_date");`,
    `CREATE INDEX IF NOT EXISTS "AttendanceLog_shift_id_idx" ON "AttendanceLog"("shift_id");`,

    // 3. Employee HR Profile extension (1:1 synced with existing User table)
    `CREATE TABLE IF NOT EXISTS "hrm_employee_profiles" (
      "id" TEXT PRIMARY KEY,
      "user_id" TEXT NOT NULL UNIQUE REFERENCES "User"("id") ON DELETE CASCADE,
      "department" TEXT,
      "designation" TEXT,
      "employment_type" TEXT NOT NULL DEFAULT 'FULL_TIME',
      "work_location" TEXT DEFAULT 'Main Plant',
      "reporting_manager_id" TEXT REFERENCES "User"("id") ON DELETE SET NULL,
      "default_shift_id" TEXT REFERENCES "hrm_shifts"("id") ON DELETE SET NULL,
      "probation_end_date" TIMESTAMP(3),
      "confirmation_date" TIMESTAMP(3),
      "notice_period_days" INTEGER NOT NULL DEFAULT 30,
      "marital_status" TEXT,
      "nationality" TEXT DEFAULT 'Indian',
      "personal_email" TEXT,
      "emergency_contact_name" TEXT,
      "emergency_contact_relation" TEXT,
      "emergency_contact_phone" TEXT,
      "badge_code" TEXT,
      "biometric_id" TEXT,
      "uan_number" TEXT,
      "pan_verified" BOOLEAN NOT NULL DEFAULT false,
      "aadhar_verified" BOOLEAN NOT NULL DEFAULT false,
      "onboarding_status" TEXT NOT NULL DEFAULT 'PREBOARDING',
      "onboarding_date" TIMESTAMP(3),
      "offer_letter_no" TEXT,
      "offer_date" TIMESTAMP(3),
      "bgv_status" TEXT NOT NULL DEFAULT 'PENDING',
      "asset_issued_notes" TEXT,
      "hr_remarks" TEXT,
      "skills" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "education" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "prior_experience" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "custom_fields" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "last_synced_at" TIMESTAMP(3),
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE INDEX IF NOT EXISTS "hrm_emp_dept_idx" ON "hrm_employee_profiles"("department");`,
    `CREATE INDEX IF NOT EXISTS "hrm_emp_mgr_idx" ON "hrm_employee_profiles"("reporting_manager_id");`,
    `CREATE INDEX IF NOT EXISTS "hrm_emp_status_idx" ON "hrm_employee_profiles"("onboarding_status");`,

    `CREATE TABLE IF NOT EXISTS "hrm_onboarding_tasks" (
      "id" TEXT PRIMARY KEY,
      "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
      "title" TEXT NOT NULL,
      "category" TEXT NOT NULL DEFAULT 'DOCUMENTATION',
      "description" TEXT,
      "is_required" BOOLEAN NOT NULL DEFAULT true,
      "is_completed" BOOLEAN NOT NULL DEFAULT false,
      "completed_at" TIMESTAMP(3),
      "completed_by" TEXT,
      "due_date" TIMESTAMP(3),
      "notes" TEXT,
      "sort_order" INTEGER NOT NULL DEFAULT 0,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE INDEX IF NOT EXISTS "hrm_onb_tasks_user_idx" ON "hrm_onboarding_tasks"("user_id");`,

    `CREATE TABLE IF NOT EXISTS "hrm_shift_assignments" (
      "id" TEXT PRIMARY KEY,
      "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
      "shift_id" TEXT NOT NULL REFERENCES "hrm_shifts"("id") ON DELETE CASCADE,
      "date" TEXT NOT NULL,
      "note" TEXT,
      "assigned_by" TEXT,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE ("user_id", "date")
    );`,
    `CREATE INDEX IF NOT EXISTS "hrm_shift_assign_date_idx" ON "hrm_shift_assignments"("date");`,

    `CREATE TABLE IF NOT EXISTS "hrm_leave_types" (
      "id" TEXT PRIMARY KEY,
      "code" TEXT NOT NULL UNIQUE,
      "name" TEXT NOT NULL UNIQUE,
      "annual_quota" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "is_paid" BOOLEAN NOT NULL DEFAULT true,
      "allow_carry_forward" BOOLEAN NOT NULL DEFAULT false,
      "max_carry_forward" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "requires_approval" BOOLEAN NOT NULL DEFAULT true,
      "color" TEXT NOT NULL DEFAULT '#3B82F6',
      "icon" TEXT NOT NULL DEFAULT 'sun',
      "description" TEXT,
      "is_active" BOOLEAN NOT NULL DEFAULT true,
      "sort_order" INTEGER NOT NULL DEFAULT 0,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,

    `CREATE TABLE IF NOT EXISTS "hrm_leave_balances" (
      "id" TEXT PRIMARY KEY,
      "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
      "leave_type_id" TEXT NOT NULL REFERENCES "hrm_leave_types"("id") ON DELETE CASCADE,
      "year" INTEGER NOT NULL,
      "allocated" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "carry_forward" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "used" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "pending" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE ("user_id", "leave_type_id", "year")
    );`,
    `CREATE INDEX IF NOT EXISTS "hrm_leave_bal_user_yr_idx" ON "hrm_leave_balances"("user_id", "year");`,

    `CREATE TABLE IF NOT EXISTS "hrm_leave_requests" (
      "id" TEXT PRIMARY KEY,
      "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
      "leave_type_id" TEXT NOT NULL REFERENCES "hrm_leave_types"("id") ON DELETE CASCADE,
      "start_date" TEXT NOT NULL,
      "end_date" TEXT NOT NULL,
      "days_count" DOUBLE PRECISION NOT NULL DEFAULT 1,
      "is_half_day" BOOLEAN NOT NULL DEFAULT false,
      "half_day_session" TEXT,
      "team_email_id" TEXT,
      "reason" TEXT,
      "status" TEXT NOT NULL DEFAULT 'PENDING',
      "approved_by" TEXT,
      "approved_by_name" TEXT,
      "approved_at" TIMESTAMP(3),
      "rejection_reason" TEXT,
      "attachment_url" TEXT,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE INDEX IF NOT EXISTS "hrm_leave_req_user_idx" ON "hrm_leave_requests"("user_id");`,
    `CREATE INDEX IF NOT EXISTS "hrm_leave_req_status_idx" ON "hrm_leave_requests"("status");`,
    `CREATE INDEX IF NOT EXISTS "hrm_leave_req_dates_idx" ON "hrm_leave_requests"("start_date", "end_date");`,

    `CREATE TABLE IF NOT EXISTS "hrm_holidays" (
      "id" TEXT PRIMARY KEY,
      "name" TEXT NOT NULL,
      "date" TEXT NOT NULL,
      "end_date" TEXT,
      "classification" TEXT NOT NULL DEFAULT 'Holiday',
      "applicability_type" TEXT NOT NULL DEFAULT 'ALL',
      "applicability_values" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "description" TEXT,
      "reminder_days_before" INTEGER,
      "notify_via_feeds" BOOLEAN NOT NULL DEFAULT true,
      "reprocess_leaves" BOOLEAN NOT NULL DEFAULT false,
      "year" INTEGER NOT NULL,
      "created_by" TEXT,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE INDEX IF NOT EXISTS "hrm_holidays_year_idx" ON "hrm_holidays"("year");`,
    `CREATE INDEX IF NOT EXISTS "hrm_holidays_date_idx" ON "hrm_holidays"("date");`,

    `CREATE TABLE IF NOT EXISTS "hrm_timesheets" (
      "id" TEXT PRIMARY KEY,
      "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
      "week_start" TEXT NOT NULL,
      "week_end" TEXT NOT NULL,
      "total_hours" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "billable_hours" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "status" TEXT NOT NULL DEFAULT 'DRAFT',
      "submitted_at" TIMESTAMP(3),
      "reviewed_by" TEXT,
      "reviewed_by_name" TEXT,
      "reviewed_at" TIMESTAMP(3),
      "remarks" TEXT,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE ("user_id", "week_start")
    );`,

    `CREATE TABLE IF NOT EXISTS "hrm_time_logs" (
      "id" TEXT PRIMARY KEY,
      "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
      "log_date" TEXT NOT NULL,
      "project_name" TEXT NOT NULL,
      "job_name" TEXT,
      "task_title" TEXT NOT NULL,
      "hours" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "start_time" TEXT,
      "end_time" TEXT,
      "billable" BOOLEAN NOT NULL DEFAULT true,
      "status" TEXT NOT NULL DEFAULT 'LOGGED',
      "notes" TEXT,
      "timesheet_id" TEXT REFERENCES "hrm_timesheets"("id") ON DELETE SET NULL,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE INDEX IF NOT EXISTS "hrm_time_logs_user_date_idx" ON "hrm_time_logs"("user_id", "log_date");`,

    `CREATE TABLE IF NOT EXISTS "hrm_announcements" (
      "id" TEXT PRIMARY KEY,
      "title" TEXT NOT NULL,
      "content" TEXT NOT NULL,
      "category" TEXT NOT NULL DEFAULT 'ANNOUNCEMENT',
      "author_id" TEXT REFERENCES "User"("id") ON DELETE SET NULL,
      "author_name" TEXT,
      "author_role" TEXT,
      "is_pinned" BOOLEAN NOT NULL DEFAULT false,
      "target_audience" TEXT NOT NULL DEFAULT 'ALL',
      "target_roles" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "target_user_ids" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "mentions" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "holiday_id" TEXT,
      "likes" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "comments" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,

    `ALTER TABLE "hrm_announcements" ADD COLUMN IF NOT EXISTS "author_role" TEXT;`,
    `ALTER TABLE "hrm_announcements" ADD COLUMN IF NOT EXISTS "target_roles" JSONB NOT NULL DEFAULT '[]'::jsonb;`,
    `ALTER TABLE "hrm_announcements" ADD COLUMN IF NOT EXISTS "target_user_ids" JSONB NOT NULL DEFAULT '[]'::jsonb;`,
    `ALTER TABLE "hrm_announcements" ADD COLUMN IF NOT EXISTS "mentions" JSONB NOT NULL DEFAULT '[]'::jsonb;`,
    `ALTER TABLE "hrm_announcements" ADD COLUMN IF NOT EXISTS "holiday_id" TEXT;`,

    `CREATE TABLE IF NOT EXISTS "hrm_announcement_views" (
      "id" TEXT PRIMARY KEY,
      "announcement_id" TEXT NOT NULL REFERENCES "hrm_announcements"("id") ON DELETE CASCADE,
      "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
      "user_name" TEXT,
      "emp_id" TEXT,
      "user_role" TEXT,
      "viewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "last_viewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE ("announcement_id", "user_id")
    );`,
    `CREATE INDEX IF NOT EXISTS "hrm_announcement_views_ann_idx" ON "hrm_announcement_views" ("announcement_id");`,
    `CREATE INDEX IF NOT EXISTS "hrm_announcement_views_user_idx" ON "hrm_announcement_views" ("user_id");`,

    `CREATE TABLE IF NOT EXISTS "hrm_polls" (
      "id" TEXT PRIMARY KEY,
      "question" TEXT NOT NULL,
      "options" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "expires_at" TIMESTAMP(3),
      "is_anonymous" BOOLEAN NOT NULL DEFAULT false,
      "is_active" BOOLEAN NOT NULL DEFAULT true,
      "created_by" TEXT,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,

    `CREATE TABLE IF NOT EXISTS "hrm_poll_votes" (
      "id" TEXT PRIMARY KEY,
      "poll_id" TEXT NOT NULL REFERENCES "hrm_polls"("id") ON DELETE CASCADE,
      "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
      "option_id" TEXT NOT NULL,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE ("poll_id", "user_id")
    );`,

    `CREATE TABLE IF NOT EXISTS "hrm_asset_allocations" (
      "id" TEXT PRIMARY KEY,
      "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
      "asset_name" TEXT NOT NULL,
      "asset_code" TEXT,
      "category" TEXT NOT NULL DEFAULT 'EQUIPMENT',
      "serial_no" TEXT,
      "issued_date" TEXT,
      "return_date" TEXT,
      "condition" TEXT NOT NULL DEFAULT 'GOOD',
      "status" TEXT NOT NULL DEFAULT 'ISSUED',
      "notes" TEXT,
      "assigned_by" TEXT,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE INDEX IF NOT EXISTS "hrm_assets_user_idx" ON "hrm_asset_allocations"("user_id");`,

    `CREATE TABLE IF NOT EXISTS "hrm_hr_requests" (
      "id" TEXT PRIMARY KEY,
      "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
      "request_type" TEXT NOT NULL,
      "subject" TEXT NOT NULL,
      "description" TEXT,
      "priority" TEXT NOT NULL DEFAULT 'NORMAL',
      "status" TEXT NOT NULL DEFAULT 'OPEN',
      "payload" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "assigned_to" TEXT,
      "resolution_note" TEXT,
      "resolved_at" TIMESTAMP(3),
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE INDEX IF NOT EXISTS "hrm_hr_req_user_idx" ON "hrm_hr_requests"("user_id");`,
    `CREATE INDEX IF NOT EXISTS "hrm_hr_req_status_idx" ON "hrm_hr_requests"("status");`,

    `CREATE TABLE IF NOT EXISTS "hrm_delegations" (
      "id" TEXT PRIMARY KEY,
      "delegator_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
      "delegatee_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
      "scope" TEXT NOT NULL DEFAULT 'ALL',
      "start_date" TEXT NOT NULL,
      "end_date" TEXT NOT NULL,
      "reason" TEXT,
      "is_active" BOOLEAN NOT NULL DEFAULT true,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,

    `CREATE TABLE IF NOT EXISTS "hrm_job_openings" (
      "id" TEXT PRIMARY KEY,
      "title" TEXT NOT NULL,
      "department" TEXT,
      "location" TEXT DEFAULT 'Main Plant',
      "employment_type" TEXT NOT NULL DEFAULT 'FULL_TIME',
      "open_positions" INTEGER NOT NULL DEFAULT 1,
      "experience_range" TEXT,
      "salary_range" TEXT,
      "description" TEXT,
      "status" TEXT NOT NULL DEFAULT 'OPEN',
      "created_by" TEXT,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,

    `CREATE TABLE IF NOT EXISTS "hrm_documents" (
      "id" TEXT PRIMARY KEY,
      "user_id" TEXT REFERENCES "User"("id") ON DELETE CASCADE,
      "title" TEXT NOT NULL,
      "category" TEXT NOT NULL DEFAULT 'POLICY',
      "file_url" TEXT NOT NULL,
      "file_name" TEXT,
      "uploaded_by" TEXT,
      "notes" TEXT,
      "is_company_wide" BOOLEAN NOT NULL DEFAULT false,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE INDEX IF NOT EXISTS "hrm_docs_user_idx" ON "hrm_documents"("user_id");`,
    `CREATE INDEX IF NOT EXISTS "hrm_employee_profiles_default_shift_id_idx" ON "hrm_employee_profiles"("default_shift_id");`,
    `CREATE INDEX IF NOT EXISTS "hrm_shift_assignments_shift_id_idx" ON "hrm_shift_assignments"("shift_id");`,
    `CREATE INDEX IF NOT EXISTS "hrm_time_logs_timesheet_id_idx" ON "hrm_time_logs"("timesheet_id");`,
    `CREATE INDEX IF NOT EXISTS "hrm_timesheets_status_idx" ON "hrm_timesheets"("status");`,
    `CREATE INDEX IF NOT EXISTS "hrm_announcements_created_at_idx" ON "hrm_announcements"("created_at");`,
    `CREATE INDEX IF NOT EXISTS "hrm_announcements_holiday_id_idx" ON "hrm_announcements"("holiday_id");`,
    `CREATE INDEX IF NOT EXISTS "hrm_asset_allocations_status_idx" ON "hrm_asset_allocations"("status");`,
    `CREATE INDEX IF NOT EXISTS "hrm_delegations_delegator_id_idx" ON "hrm_delegations"("delegator_id");`,
    `CREATE INDEX IF NOT EXISTS "hrm_delegations_delegatee_id_idx" ON "hrm_delegations"("delegatee_id");`,
    `CREATE INDEX IF NOT EXISTS "hrm_job_openings_status_idx" ON "hrm_job_openings"("status");`,
    `CREATE INDEX IF NOT EXISTS "hrm_documents_is_company_wide_idx" ON "hrm_documents"("is_company_wide");`,
  ];

  let applied = 0;
  const errors = [];

  for (const sql of statements) {
    try {
      await prisma.$executeRawUnsafe(sql);
      applied += 1;
    } catch (err) {
      errors.push(err);
      console.warn('[ensureHrmSchema] DDL notice:', err?.message || err);
    }
  }

  // Seed default departments (idempotent; explicit updated_at for NOT NULL columns without SQL DEFAULT)
  for (const dept of DEFAULT_DEPARTMENTS) {
    try {
      await prisma.$executeRawUnsafe(
        `INSERT INTO "hrm_departments" ("id", "name", "code", "description", "updated_at") VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP) ON CONFLICT ("name") DO NOTHING`,
        crypto.randomUUID(),
        dept.name,
        dept.code,
        dept.description
      );
    } catch (err) {
      console.warn('[ensureHrmSchema] Dept seed notice:', err?.message || err);
    }
  }

  // Seed default shifts (idempotent; explicit updated_at for NOT NULL columns without SQL DEFAULT)
  let defaultShiftId = null;
  for (const s of DEFAULT_SHIFTS) {
    try {
      await prisma.$executeRawUnsafe(
        `INSERT INTO "hrm_shifts" ("id", "name", "code", "start_time", "end_time", "grace_minutes", "break_minutes", "half_day_hours", "full_day_hours", "weekly_off_days", "color", "is_default", "description", "updated_at")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, CURRENT_TIMESTAMP)
         ON CONFLICT ("code") DO NOTHING`,
        crypto.randomUUID(),
        s.name,
        s.code,
        s.start_time,
        s.end_time,
        s.grace_minutes,
        s.break_minutes,
        s.half_day_hours,
        s.full_day_hours,
        s.weekly_off_days,
        s.color,
        s.is_default,
        s.description
      );
    } catch (err) {
      console.warn('[ensureHrmSchema] Shift seed notice:', err?.message || err);
    }
  }

  try {
    const defRows = await prisma.$queryRawUnsafe(`SELECT "id" FROM "hrm_shifts" WHERE "is_default" = true LIMIT 1`);
    if (Array.isArray(defRows) && defRows[0]?.id) defaultShiftId = defRows[0].id;
    if (!defaultShiftId) {
      const anyRows = await prisma.$queryRawUnsafe(`SELECT "id" FROM "hrm_shifts" LIMIT 1`);
      defaultShiftId = anyRows?.[0]?.id || null;
    }
  } catch {}

  // Seed default leave types (idempotent; explicit updated_at for NOT NULL columns without SQL DEFAULT)
  for (const lt of DEFAULT_LEAVE_TYPES) {
    try {
      await prisma.$executeRawUnsafe(
        `INSERT INTO "hrm_leave_types" ("id", "code", "name", "annual_quota", "is_paid", "allow_carry_forward", "max_carry_forward", "color", "icon", "sort_order", "description", "updated_at")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, CURRENT_TIMESTAMP)
         ON CONFLICT ("code") DO NOTHING`,
        crypto.randomUUID(),
        lt.code,
        lt.name,
        lt.annual_quota,
        lt.is_paid,
        lt.allow_carry_forward,
        lt.max_carry_forward,
        lt.color,
        lt.icon,
        lt.sort_order,
        lt.description
      );
    } catch (err) {
      console.warn('[ensureHrmSchema] LeaveType seed notice:', err?.message || err);
    }
  }

  // Non-destructively sync existing User rows -> hrm_employee_profiles, hrm_onboarding_tasks, hrm_leave_balances
  try {
    const users = await prisma.$queryRawUnsafe(`SELECT "id", "role", "emp_id", "doj" FROM "User"`);
    const leaveTypes = await prisma.$queryRawUnsafe(`SELECT "id", "annual_quota" FROM "hrm_leave_types" WHERE "is_active" = true`);
    const currentYear = new Date().getFullYear();

    for (const u of users || []) {
      const dept = ROLE_TO_DEPT[u.role] || 'Production';
      const desig = ROLE_TO_DESIGNATION[u.role] || String(u.role || 'Staff').replace(/_/g, ' ');
      const existingProf = await prisma.$queryRawUnsafe(`SELECT "id" FROM "hrm_employee_profiles" WHERE "user_id" = $1 LIMIT 1`, u.id);

      if (!existingProf || existingProf.length === 0) {
        await prisma.$executeRawUnsafe(
          `INSERT INTO "hrm_employee_profiles" ("id", "user_id", "department", "designation", "default_shift_id", "onboarding_status", "onboarding_date", "badge_code", "bgv_status", "last_synced_at", "updated_at")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
           ON CONFLICT ("user_id") DO NOTHING`,
          crypto.randomUUID(),
          u.id,
          dept,
          desig,
          defaultShiftId,
          'COMPLETED',
          u.doj || new Date(),
          u.emp_id || null,
          'VERIFIED'
        );

        // Seed completed checklist items for already-existing employees
        for (const t of DEFAULT_ONBOARDING_TASKS) {
          await prisma.$executeRawUnsafe(
            `INSERT INTO "hrm_onboarding_tasks" ("id", "user_id", "title", "category", "is_required", "is_completed", "completed_at", "completed_by", "sort_order", "updated_at")
             VALUES ($1, $2, $3, $4, true, true, CURRENT_TIMESTAMP, 'System Sync', $5, CURRENT_TIMESTAMP)`,
            crypto.randomUUID(),
            u.id,
            t.title,
            t.category,
            t.sort_order
          );
        }
      }

      for (const lt of leaveTypes || []) {
        await prisma.$executeRawUnsafe(
          `INSERT INTO "hrm_leave_balances" ("id", "user_id", "leave_type_id", "year", "allocated", "carry_forward", "used", "pending", "updated_at")
           VALUES ($1, $2, $3, $4, $5, 0, 0, 0, CURRENT_TIMESTAMP)
           ON CONFLICT ("user_id", "leave_type_id", "year") DO NOTHING`,
          crypto.randomUUID(),
          u.id,
          lt.id,
          currentYear,
          Number(lt.annual_quota || 0)
        );
      }
    }

    // Backfill work_date and shift_name on existing AttendanceLog rows (only where NULL)
    await prisma.$executeRawUnsafe(`
      UPDATE "AttendanceLog"
      SET "work_date" = TO_CHAR("checkIn", 'YYYY-MM-DD')
      WHERE "work_date" IS NULL;
    `);
    if (defaultShiftId) {
      await prisma.$executeRawUnsafe(
        `UPDATE "AttendanceLog" SET "shift_id" = $1, "shift_name" = 'General' WHERE "shift_id" IS NULL`,
        defaultShiftId
      );
    }
  } catch (err) {
    console.warn('[ensureHrmSchema] Initial user sync notice:', err?.message || err);
  }

  // Seed one welcome announcement if empty
  try {
    const annCount = await prisma.$queryRawUnsafe(`SELECT COUNT(*)::int AS cnt FROM "hrm_announcements"`);
    if (Number(annCount?.[0]?.cnt || 0) === 0) {
      const adminRows = await prisma.$queryRawUnsafe(`SELECT "id", "name" FROM "User" WHERE "role" = 'MAIN_MASTER' LIMIT 1`);
      const author = adminRows?.[0] || null;
      await prisma.$executeRawUnsafe(
        `INSERT INTO "hrm_announcements" ("id", "title", "content", "category", "author_id", "author_name", "is_pinned", "target_audience", "updated_at")
         VALUES ($1, $2, $3, 'ANNOUNCEMENT', $4, $5, true, 'ALL', CURRENT_TIMESTAMP)`,
        crypto.randomUUID(),
        'Welcome to the new HR Management (HRM) Module',
        'Use My Space to check in/out with shift & location tracking, apply for leave, log your daily hours, and view schedules. All employees with and without app access are synced from User Management.',
        author?.id || null,
        author?.name || 'HR Admin'
      );
    }
  } catch {}

  if (errors.length === 0) {
    isEnsured = true;
  }

  return { applied, errors };
}

if (require.main === module) {
  ensureHrmSchema(defaultPrisma, true)
    .then(async (res) => {
      console.log(`HRM schema ensured successfully (applied=${res.applied}, errors=${res.errors.length}).`);
      await defaultPrisma.$disconnect();
      process.exit(res.errors.length > 0 ? 1 : 0);
    })
    .catch(async (err) => {
      console.error('HRM schema migration error:', err);
      await defaultPrisma.$disconnect();
      process.exit(1);
    });
}

module.exports = { ensureHrmSchema, DEFAULT_LEAVE_TYPES, DEFAULT_ONBOARDING_TASKS, ROLE_TO_DEPT, ROLE_TO_DESIGNATION };
