const prisma = require('../../database/prisma');
const {
  DEFAULT_ONBOARDING_TASKS,
  ROLE_TO_DEPT,
  ROLE_TO_DESIGNATION,
} = require('../../database/migrations/ensure_hrm_schema');

const HR_ADMIN_ROLES = ['MAIN_MASTER'];
const HR_VIEW_ROLES = ['MAIN_MASTER', 'SUPERVISOR'];

const isHrAdmin = (user) => Boolean(user && HR_ADMIN_ROLES.includes(String(user.role || '').toUpperCase()));
const isHrViewer = (user) => Boolean(user && HR_VIEW_ROLES.includes(String(user.role || '').toUpperCase()));

const USER_PUBLIC_SELECT = {
  id: true,
  name: true,
  username: true,
  email: true,
  emails: true,
  role: true,
  empId: true,
  ipAddress: true,
  profilePhoto: true,
  isActive: true,
  hasAppAccess: true,
  createdAt: true,
  updatedAt: true,
  contactNo: true,
  contacts: true,
  dob: true,
  doj: true,
  gender: true,
  bloodGroup: true,
  fatherName: true,
  fatherContact: true,
  motherName: true,
  motherContact: true,
  husbandName: true,
  husbandContact: true,
  spouseName: true,
  spouseContact: true,
  presentAddress: true,
  permanentAddress: true,
  aadhar: true,
  pan: true,
  epfoNo: true,
  esiNo: true,
  bankAccountName: true,
  bankName: true,
  bankAccountNo: true,
  bankBranch: true,
  bankIfsc: true,
  familyRemarks: true,
  grossPay: true,
  yearlyCtc: true,
  workingHours: true,
  selfiePhoto: true,
  selfieLocation: true,
  cv: true,
  presentAddressProof: true,
  permanentAddressProof: true,
  aadharDoc: true,
  panDoc: true,
  bankProof: true,
  familyDoc: true,
  familyPhotos: true,
  attachments: true,
};

const USER_MINI_SELECT = {
  id: true,
  empId: true,
  name: true,
  email: true,
  role: true,
  profilePhoto: true,
  contactNo: true,
  hasAppAccess: true,
  isActive: true,
  workingHours: true,
  dob: true,
  doj: true,
};

function toIstDateStr(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function toIstTimeStr(dateInput) {
  if (!dateInput) return '';
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d);
}

function toIstMinutesOfDay(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const h = Number(parts.find((p) => p.type === 'hour')?.value || 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value || 0);
  return h * 60 + m;
}

function parseHHMM(hhmm = '09:00') {
  const [h, m] = String(hhmm || '09:00').split(':').map((n) => Number(n) || 0);
  return h * 60 + m;
}

function formatHHMMTo12h(hhmm = '09:00') {
  const [hRaw, mRaw] = String(hhmm || '09:00').split(':').map((n) => Number(n) || 0);
  const ampm = hRaw >= 12 ? 'PM' : 'AM';
  const h = hRaw % 12 === 0 ? 12 : hRaw % 12;
  return `${h}:${String(mRaw).padStart(2, '0')} ${ampm}`;
}

function getDateRangeArray(startStr, endStr) {
  const dates = [];
  const start = new Date(`${startStr}T00:00:00Z`);
  const end = new Date(`${endStr}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return dates;
  const cursor = new Date(start);
  let guard = 0;
  while (cursor <= end && guard < 400) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard += 1;
  }
  return dates;
}

function getWeekBounds(dateStr) {
  const ref = dateStr ? new Date(`${dateStr}T00:00:00Z`) : new Date(`${toIstDateStr()}T00:00:00Z`);
  const dow = ref.getUTCDay(); // 0 = Sun ... 6 = Sat
  const sun = new Date(ref);
  sun.setUTCDate(ref.getUTCDate() - dow);
  const sat = new Date(sun);
  sat.setUTCDate(sun.getUTCDate() + 6);
  return {
    weekStart: sun.toISOString().slice(0, 10),
    weekEnd: sat.toISOString().slice(0, 10),
    dates: getDateRangeArray(sun.toISOString().slice(0, 10), sat.toISOString().slice(0, 10)),
  };
}

function getDayOfWeek(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? -1 : d.getUTCDay();
}

function parseJsonArray(val, fallback = []) {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try {
      const p = JSON.parse(val);
      return Array.isArray(p) ? p : fallback;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function parseDateOrNull(val) {
  if (!val) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

function cleanStr(val) {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  return s === '' ? null : s;
}

function isHolidayApplicableToEmployee(holiday, employeeProfile, effectiveShift) {
  if (!holiday) return false;
  const type = String(holiday.applicabilityType || 'ALL').toUpperCase();
  if (type === 'ALL' || !type) return true;
  const values = parseJsonArray(holiday.applicabilityValues, []).map((v) => String(v).toLowerCase());
  if (values.length === 0) return true;

  if (type === 'SHIFTS' || type === 'SHIFT') {
    const sId = String(effectiveShift?.id || employeeProfile?.defaultShiftId || '').toLowerCase();
    const sName = String(effectiveShift?.name || '').toLowerCase();
    const sCode = String(effectiveShift?.code || '').toLowerCase();
    return values.includes(sId) || values.includes(sName) || values.includes(sCode);
  }
  if (type === 'DEPARTMENT' || type === 'DEPARTMENTS') {
    return values.includes(String(employeeProfile?.department || '').toLowerCase());
  }
  if (type === 'LOCATION' || type === 'LOCATIONS') {
    return values.includes(String(employeeProfile?.workLocation || '').toLowerCase());
  }
  return true;
}

async function getDefaultShift() {
  let shift = await prisma.hrmShift.findFirst({ where: { isDefault: true, isActive: true } });
  if (!shift) {
    shift = await prisma.hrmShift.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
  }
  return shift;
}

async function getEffectiveShiftForUser(userId, dateStr = toIstDateStr()) {
  const assignment = await prisma.hrmShiftAssignment.findUnique({
    where: { userId_date: { userId, date: dateStr } },
    include: { shift: true },
  });
  if (assignment?.shift) return assignment.shift;

  const profile = await prisma.hrmEmployeeProfile.findUnique({
    where: { userId },
    include: { defaultShift: true },
  });
  if (profile?.defaultShift) return profile.defaultShift;

  return getDefaultShift();
}

async function ensureProfileForUser(user, defaultShiftId = null) {
  if (!user?.id) return null;
  const existing = await prisma.hrmEmployeeProfile.findUnique({ where: { userId: user.id } });
  if (existing) return existing;

  const fallbackShiftId = defaultShiftId || (await getDefaultShift())?.id || null;
  return prisma.hrmEmployeeProfile.create({
    data: {
      userId: user.id,
      department: ROLE_TO_DEPT[user.role] || 'Production',
      designation: ROLE_TO_DESIGNATION[user.role] || String(user.role || 'Staff').replace(/_/g, ' '),
      defaultShiftId: fallbackShiftId,
      onboardingStatus: 'COMPLETED',
      onboardingDate: user.doj || new Date(),
      badgeCode: user.empId || null,
      bgvStatus: 'VERIFIED',
      lastSyncedAt: new Date(),
    },
  });
}

async function ensureOnboardingTasksForUser(userId, markCompleted = false, completedBy = 'System Sync') {
  const count = await prisma.hrmOnboardingTask.count({ where: { userId } });
  if (count > 0) return;

  await prisma.hrmOnboardingTask.createMany({
    data: DEFAULT_ONBOARDING_TASKS.map((t) => ({
      userId,
      title: t.title,
      category: t.category,
      isRequired: true,
      isCompleted: Boolean(markCompleted),
      completedAt: markCompleted ? new Date() : null,
      completedBy: markCompleted ? completedBy : null,
      sortOrder: t.sort_order,
    })),
  });
}

async function ensureLeaveBalancesForUser(userId, year = new Date().getFullYear()) {
  const leaveTypes = await prisma.hrmLeaveType.findMany({ where: { isActive: true } });
  for (const lt of leaveTypes) {
    await prisma.hrmLeaveBalance.upsert({
      where: { userId_leaveTypeId_year: { userId, leaveTypeId: lt.id, year } },
      update: {},
      create: {
        userId,
        leaveTypeId: lt.id,
        year,
        allocated: Number(lt.annualQuota || 0),
        carryForward: 0,
        used: 0,
        pending: 0,
      },
    });
  }
}

function serializeDecimal(val) {
  if (val === null || val === undefined) return null;
  const n = Number(val);
  return Number.isNaN(n) ? null : n;
}

function mapUserWithProfile(user, profile, tasks = [], shiftsMap = new Map(), managersMap = new Map()) {
  const isNoAccess = user.hasAppAccess === false || String(user.email || '').endsWith('@staff.local');
  const totalTasks = tasks.length;
  const completedTasks = tasks.filter((t) => t.isCompleted).length;
  const progressPct = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
  const defaultShift = profile?.defaultShift || (profile?.defaultShiftId ? shiftsMap.get(profile.defaultShiftId) : null) || null;
  const manager = profile?.reportingManager || (profile?.reportingManagerId ? managersMap.get(profile.reportingManagerId) : null) || null;

  return {
    id: user.id,
    empId: user.empId || '',
    name: user.name,
    username: user.username || null,
    email: user.email,
    emails: parseJsonArray(user.emails, user.email ? [user.email] : []),
    role: user.role,
    hasAppAccess: !isNoAccess,
    isActive: user.isActive !== false,
    profilePhoto: user.profilePhoto || null,
    contactNo: user.contactNo || null,
    contacts: parseJsonArray(user.contacts, user.contactNo ? [user.contactNo] : []),
    dob: user.dob || null,
    doj: user.doj || null,
    gender: user.gender || null,
    bloodGroup: user.bloodGroup || null,
    fatherName: user.fatherName || null,
    fatherContact: user.fatherContact || null,
    motherName: user.motherName || null,
    motherContact: user.motherContact || null,
    husbandName: user.husbandName || null,
    husbandContact: user.husbandContact || null,
    spouseName: user.spouseName || null,
    spouseContact: user.spouseContact || null,
    presentAddress: user.presentAddress || null,
    permanentAddress: user.permanentAddress || null,
    aadhar: user.aadhar || null,
    pan: user.pan || null,
    epfoNo: user.epfoNo || null,
    esiNo: user.esiNo || null,
    bankAccountName: user.bankAccountName || null,
    bankName: user.bankName || null,
    bankAccountNo: user.bankAccountNo || null,
    bankBranch: user.bankBranch || null,
    bankIfsc: user.bankIfsc || null,
    familyRemarks: user.familyRemarks || null,
    grossPay: serializeDecimal(user.grossPay),
    yearlyCtc: serializeDecimal(user.yearlyCtc),
    workingHours: user.workingHours || '8 hrs/day',
    ipAddress: user.ipAddress || null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    // Extended HRM profile
    profile: profile
      ? {
          id: profile.id,
          department: profile.department || ROLE_TO_DEPT[user.role] || 'Production',
          designation: profile.designation || ROLE_TO_DESIGNATION[user.role] || String(user.role || '').replace(/_/g, ' '),
          employmentType: profile.employmentType || 'FULL_TIME',
          workLocation: profile.workLocation || 'Main Plant',
          reportingManagerId: profile.reportingManagerId || null,
          reportingManager: manager
            ? { id: manager.id, name: manager.name, empId: manager.empId, role: manager.role }
            : null,
          defaultShiftId: profile.defaultShiftId || null,
          defaultShift: defaultShift
            ? {
                id: defaultShift.id,
                name: defaultShift.name,
                code: defaultShift.code,
                startTime: defaultShift.startTime,
                endTime: defaultShift.endTime,
                color: defaultShift.color,
              }
            : null,
          probationEndDate: profile.probationEndDate || null,
          confirmationDate: profile.confirmationDate || null,
          noticePeriodDays: profile.noticePeriodDays ?? 30,
          maritalStatus: profile.maritalStatus || null,
          nationality: profile.nationality || 'Indian',
          personalEmail: profile.personalEmail || null,
          emergencyContactName: profile.emergencyContactName || null,
          emergencyContactRelation: profile.emergencyContactRelation || null,
          emergencyContactPhone: profile.emergencyContactPhone || null,
          badgeCode: profile.badgeCode || user.empId || null,
          biometricId: profile.biometricId || null,
          uanNumber: profile.uanNumber || null,
          panVerified: Boolean(profile.panVerified),
          aadharVerified: Boolean(profile.aadharVerified),
          onboardingStatus: profile.onboardingStatus || 'PREBOARDING',
          onboardingDate: profile.onboardingDate || null,
          offerLetterNo: profile.offerLetterNo || null,
          offerDate: profile.offerDate || null,
          bgvStatus: profile.bgvStatus || 'PENDING',
          assetIssuedNotes: profile.assetIssuedNotes || null,
          hrRemarks: profile.hrRemarks || null,
          skills: parseJsonArray(profile.skills, []),
          education: parseJsonArray(profile.education, []),
          priorExperience: parseJsonArray(profile.priorExperience, []),
          customFields: profile.customFields || {},
          lastSyncedAt: profile.lastSyncedAt || null,
        }
      : {
          department: ROLE_TO_DEPT[user.role] || 'Production',
          designation: ROLE_TO_DESIGNATION[user.role] || String(user.role || '').replace(/_/g, ' '),
          employmentType: 'FULL_TIME',
          workLocation: 'Main Plant',
          reportingManagerId: null,
          reportingManager: null,
          defaultShiftId: null,
          defaultShift: null,
          onboardingStatus: 'PREBOARDING',
          bgvStatus: 'PENDING',
          skills: [],
          education: [],
          priorExperience: [],
          customFields: {},
        },
    onboardingTasks: tasks,
    onboardingProgress: {
      completed: completedTasks,
      total: totalTasks,
      percent: progressPct,
    },
  };
}

function buildError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

module.exports = {
  HR_ADMIN_ROLES,
  HR_VIEW_ROLES,
  isHrAdmin,
  isHrViewer,
  USER_PUBLIC_SELECT,
  USER_MINI_SELECT,
  toIstDateStr,
  toIstTimeStr,
  toIstMinutesOfDay,
  parseHHMM,
  formatHHMMTo12h,
  getDateRangeArray,
  getWeekBounds,
  getDayOfWeek,
  parseJsonArray,
  parseDateOrNull,
  cleanStr,
  isHolidayApplicableToEmployee,
  getDefaultShift,
  getEffectiveShiftForUser,
  ensureProfileForUser,
  ensureOnboardingTasksForUser,
  ensureLeaveBalancesForUser,
  serializeDecimal,
  mapUserWithProfile,
  buildError,
};
