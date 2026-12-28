const prisma = require('../../database/prisma');
const { ensureUserEmployeeMasterSchema } = require('../../database/migrations/ensure_user_employee_master_schema');

const USER_FIELD_TO_DB_COLUMN = {
  id: 'id',
  name: 'name',
  username: 'username',
  email: 'email',
  role: 'role',
  empId: 'emp_id',
  ipAddress: 'ipAddress',
  profilePhoto: 'profilePhoto',
  isActive: 'isActive',
  hasAppAccess: 'has_app_access',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  contactNo: 'contact_no',
  contacts: 'contacts',
  emails: 'emails',
  dob: 'dob',
  doj: 'doj',
  gender: 'gender',
  bloodGroup: 'blood_group',
  fatherName: 'father_name',
  fatherContact: 'father_contact',
  motherName: 'mother_name',
  motherContact: 'mother_contact',
  husbandName: 'husband_name',
  husbandContact: 'husband_contact',
  spouseName: 'spouse_name',
  spouseContact: 'spouse_contact',
  presentAddress: 'present_address',
  presentAddressProof: 'present_address_proof',
  permanentAddress: 'permanent_address',
  permanentAddressProof: 'permanent_address_proof',
  aadhar: 'aadhar',
  aadharDoc: 'aadhar_doc',
  pan: 'pan',
  panDoc: 'pan_doc',
  epfoNo: 'epfo_no',
  esiNo: 'esi_no',
  bankAccountName: 'bank_account_name',
  bankName: 'bank_name',
  bankAccountNo: 'bank_account_no',
  bankBranch: 'bank_branch',
  bankIfsc: 'bank_ifsc',
  bankProof: 'bank_proof',
  familyRemarks: 'family_remarks',
  familyDoc: 'family_doc',
  attachments: 'attachments',
  grossPay: 'gross_pay',
  yearlyCtc: 'yearly_ctc',
  workingHours: 'working_hours',
  familyPhotos: 'family_photos',
  selfiePhoto: 'selfie_photo',
  selfieLocation: 'selfie_location',
  cv: 'cv'
};

const USER_CORE_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  empId: true,
  ipAddress: true,
  profilePhoto: true,
  isActive: true,
  createdAt: true,
  updatedAt: true
};

const USER_SAFE_SELECT = Object.keys(USER_FIELD_TO_DB_COLUMN).reduce((acc, key) => {
  acc[key] = true;
  return acc;
}, {});

function enrichWithDefaultEmployeeFields(user) {
  if (!user) return user;
  return {
    username: null,
    hasAppAccess: user.hasAppAccess !== false,
    contactNo: null,
    contacts: [],
    emails: [],
    dob: null,
    doj: null,
    gender: null,
    bloodGroup: null,
    fatherName: null,
    fatherContact: null,
    motherName: null,
    motherContact: null,
    husbandName: null,
    husbandContact: null,
    spouseName: null,
    spouseContact: null,
    presentAddress: null,
    presentAddressProof: null,
    permanentAddress: null,
    permanentAddressProof: null,
    aadhar: null,
    aadharDoc: null,
    pan: null,
    panDoc: null,
    epfoNo: null,
    esiNo: null,
    bankAccountName: null,
    bankName: null,
    bankAccountNo: null,
    bankBranch: null,
    bankIfsc: null,
    bankProof: null,
    familyRemarks: null,
    familyDoc: null,
    attachments: [],
    grossPay: null,
    yearlyCtc: null,
    workingHours: null,
    familyPhotos: [],
    selfiePhoto: null,
    selfieLocation: null,
    cv: null,
    ...user
  };
}

function isMissingColumnError(err) {
  const msg = String(err?.message || '');
  return err?.code === 'P2022' || /does not exist/i.test(msg) || /Unknown column/i.test(msg);
}

let _cachedUserColumnSet = null;
let _schemaHealAttempted = false;

async function fetchUserColumnSet() {
  if (typeof prisma.$queryRawUnsafe !== 'function') return null;
  const cols = await prisma.$queryRawUnsafe(`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'User'
  `);
  if (!Array.isArray(cols) || cols.length === 0) return null;
  return new Set(cols.map(c => c.column_name));
}

async function getAvailableUserColumnSet(forceRefresh = false) {
  if (_cachedUserColumnSet && !forceRefresh) return _cachedUserColumnSet;
  try {
    let colSet = await fetchUserColumnSet();
    if (
      colSet &&
      !_schemaHealAttempted &&
      (!colSet.has('username') || !colSet.has('has_app_access') || !colSet.has('contact_no'))
    ) {
      _schemaHealAttempted = true;
      try {
        await ensureUserEmployeeMasterSchema();
        const refreshed = await fetchUserColumnSet();
        if (refreshed) colSet = refreshed;
      } catch (healErr) {
        console.warn('[UserRepository] Self-heal schema notice:', healErr?.message || healErr);
      }
    }
    _cachedUserColumnSet = colSet;
  } catch (err) {
    _cachedUserColumnSet = null;
  }
  return _cachedUserColumnSet;
}

function buildSelectFromColumnSet(colSet) {
  if (!colSet) return USER_SAFE_SELECT;
  const select = { ...USER_CORE_SELECT };
  for (const [field, dbCol] of Object.entries(USER_FIELD_TO_DB_COLUMN)) {
    if (colSet.has(dbCol)) {
      select[field] = true;
    }
  }
  return select;
}

function filterDataByColumnSet(data, colSet) {
  if (!colSet || !data || typeof data !== 'object') return { ...data };
  const filtered = {};
  for (const [key, val] of Object.entries(data)) {
    const dbCol = USER_FIELD_TO_DB_COLUMN[key];
    if (!dbCol || colSet.has(dbCol)) {
      filtered[key] = val;
    }
  }
  return filtered;
}

async function runWithSchemaFallback(queryFn, coreFallbackFn) {
  const colSet = await getAvailableUserColumnSet();
  const select = buildSelectFromColumnSet(colSet);
  try {
    const res = await queryFn(select, colSet);
    if (!colSet || colSet.size < Object.keys(USER_FIELD_TO_DB_COLUMN).length) {
      return Array.isArray(res)
        ? res.map(enrichWithDefaultEmployeeFields)
        : enrichWithDefaultEmployeeFields(res);
    }
    return res;
  } catch (err) {
    if (!isMissingColumnError(err)) throw err;
    console.warn('[UserRepository] Missing column detected, falling back to core User select:', err.message);
    _cachedUserColumnSet = null;
    const refreshedColSet = await getAvailableUserColumnSet(true);
    const fallbackSelect = refreshedColSet ? buildSelectFromColumnSet(refreshedColSet) : USER_CORE_SELECT;
    try {
      const retryRes = await (coreFallbackFn
        ? coreFallbackFn(fallbackSelect, refreshedColSet)
        : queryFn(fallbackSelect, refreshedColSet));
      return Array.isArray(retryRes)
        ? retryRes.map(enrichWithDefaultEmployeeFields)
        : enrichWithDefaultEmployeeFields(retryRes);
    } catch (retryErr) {
      if (!isMissingColumnError(retryErr)) throw retryErr;
      const coreRes = await (coreFallbackFn
        ? coreFallbackFn(USER_CORE_SELECT, null)
        : queryFn(USER_CORE_SELECT, null));
      return Array.isArray(coreRes)
        ? coreRes.map(enrichWithDefaultEmployeeFields)
        : enrichWithDefaultEmployeeFields(coreRes);
    }
  }
}

class UserRepository {
  async findAll() {
    return runWithSchemaFallback((select) =>
      prisma.user.findMany({
        select,
        orderBy: { createdAt: 'desc' }
      })
    );
  }

  async findByEmail(email) {
    if (!email) return null;
    return runWithSchemaFallback((select) =>
      prisma.user.findUnique({
        where: { email },
        select
      })
    );
  }

  async findByUsername(username) {
    const clean = typeof username === 'string' ? username.trim() : '';
    if (!clean) return null;
    const colSet = await getAvailableUserColumnSet();
    if (colSet && !colSet.has('username')) {
      return null;
    }
    const select = buildSelectFromColumnSet(colSet);
    try {
      const user = await prisma.user.findFirst({
        where: { username: { equals: clean, mode: 'insensitive' } },
        select
      });
      return enrichWithDefaultEmployeeFields(user);
    } catch (err) {
      if (isMissingColumnError(err)) {
        _cachedUserColumnSet = null;
        return null;
      }
      throw err;
    }
  }

  async findById(id) {
    if (!id) return null;
    return runWithSchemaFallback((select) =>
      prisma.user.findUnique({
        where: { id },
        select
      })
    );
  }

  async findByEmpId(empId) {
    if (!empId) return null;
    return runWithSchemaFallback((select) =>
      prisma.user.findUnique({
        where: { empId },
        select
      })
    );
  }

  async getNextEmpId() {
    const users = await prisma.user.findMany({
      select: { empId: true }
    });

    let maxSeq = 0;
    for (const u of users) {
      if (!u.empId) continue;
      const vteMatch = u.empId.match(/^VTE-?(\d+)/i) || u.empId.match(/(\d+)$/);
      if (vteMatch) {
        const num = parseInt(vteMatch[1], 10);
        if (!isNaN(num) && num > maxSeq) {
          maxSeq = num;
        }
      }
    }

    const nextSeq = maxSeq + 1;
    return `VTE${String(nextSeq).padStart(4, '0')}`;
  }

  async create(data) {
    return runWithSchemaFallback(
      (select, colSet) =>
        prisma.user.create({
          data: filterDataByColumnSet(data, colSet),
          select
        }),
      (fallbackSelect, colSet) => {
        const coreData = colSet
          ? filterDataByColumnSet(data, colSet)
          : {
              name: data.name,
              email: data.email,
              passwordHash: data.passwordHash,
              role: data.role,
              empId: data.empId,
              ipAddress: data.ipAddress,
              profilePhoto: data.profilePhoto,
              isActive: data.isActive
            };
        return prisma.user.create({
          data: coreData,
          select: fallbackSelect
        });
      }
    );
  }

  async update(id, data) {
    const hasPasswordUpdate = Boolean(data && data.passwordHash);
    const isDeactivating = Boolean(data && (data.isActive === false || data.hasAppAccess === false));
    const shouldBumpTokenVersion = hasPasswordUpdate || isDeactivating;
    const executeUpdate = async (client, select, filteredData) => {
      const updated = await client.user.update({
        where: { id },
        data: filteredData,
        select
      });
      if (shouldBumpTokenVersion) {
        try {
          if (hasPasswordUpdate) {
            await client.$executeRawUnsafe(
              `UPDATE "User" SET token_version = COALESCE(token_version, 0) + 1, password_changed_at = CURRENT_TIMESTAMP WHERE id = $1`,
              id
            );
          } else {
            await client.$executeRawUnsafe(
              `UPDATE "User" SET token_version = COALESCE(token_version, 0) + 1 WHERE id = $1`,
              id
            );
          }
        } catch (err) {
          console.warn('[UserRepository] Notice: Failed to bump token_version:', err?.message || err);
        }
      }
      return updated;
    };

    const runUpdateQuery = (select, filteredData) => {
      if (!shouldBumpTokenVersion || typeof prisma.$transaction !== 'function') {
        return executeUpdate(prisma, select, filteredData);
      }
      return prisma.$transaction((tx) => executeUpdate(tx, select, filteredData));
    };

    return runWithSchemaFallback(
      (select, colSet) =>
        runUpdateQuery(select, filterDataByColumnSet(data, colSet)),
      (fallbackSelect, colSet) => {
        let safeData;
        if (colSet) {
          safeData = filterDataByColumnSet(data, colSet);
        } else {
          safeData = {};
          ['name', 'email', 'passwordHash', 'role', 'empId', 'ipAddress', 'profilePhoto', 'isActive'].forEach(f => {
            if (data[f] !== undefined) safeData[f] = data[f];
          });
        }
        return runUpdateQuery(fallbackSelect, safeData);
      }
    );
  }

  async updateProfile(id, data) {
    return runWithSchemaFallback(
      (select, colSet) =>
        prisma.user.update({
          where: { id },
          data: filterDataByColumnSet(data, colSet),
          select
        }),
      (fallbackSelect, colSet) => {
        let safeData;
        if (colSet) {
          safeData = filterDataByColumnSet(data, colSet);
        } else {
          safeData = {};
          ['name', 'email', 'profilePhoto'].forEach(f => {
            if (data[f] !== undefined) safeData[f] = data[f];
          });
        }
        return prisma.user.update({
          where: { id },
          data: safeData,
          select: fallbackSelect
        });
      }
    );
  }

  async delete(id) {
    const updated = await prisma.user.update({
      where: { id },
      data: { isActive: false },
      select: { id: true, name: true, isActive: true }
    });
    try {
      await prisma.$executeRawUnsafe(
        `UPDATE "User" SET token_version = COALESCE(token_version, 0) + 1 WHERE id = $1`,
        id
      );
    } catch (err) {
      console.warn('[UserRepository] Notice: Failed to bump token_version on deactivate:', err?.message || err);
    }
    return updated;
  }

  async hardDelete(id) {
    return prisma.user.delete({
      where: { id },
      select: { id: true, empId: true, name: true, email: true }
    });
  }
}

const repo = new UserRepository();
repo.__resetColumnCacheForTests = () => {
  _cachedUserColumnSet = null;
  _schemaHealAttempted = false;
};
repo.__USER_CORE_SELECT = USER_CORE_SELECT;
repo.__USER_SAFE_SELECT = USER_SAFE_SELECT;

module.exports = repo;
