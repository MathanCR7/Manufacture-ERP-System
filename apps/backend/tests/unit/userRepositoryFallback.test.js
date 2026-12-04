const prisma = require('../../src/database/prisma');
const userRepository = require('../../src/modules/user/user.repository');
const authRepository = require('../../src/modules/auth/auth.repository');
const { ensureUserEmployeeMasterSchema } = require('../../src/database/migrations/ensure_user_employee_master_schema');

jest.mock('../../src/database/prisma', () => ({
  $queryRawUnsafe: jest.fn(),
  user: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn()
  }
}));

jest.mock('../../src/database/migrations/ensure_user_employee_master_schema', () => ({
  ensureUserEmployeeMasterSchema: jest.fn().mockResolvedValue()
}));

describe('UserRepository & AuthRepository schema-drift resilience (P2022 fallback)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    userRepository.__resetColumnCacheForTests();
  });

  test('findAll omits missing username/has_app_access columns when PostgreSQL User table is behind schema.prisma', async () => {
    const staleCols = [
      { column_name: 'id' },
      { column_name: 'name' },
      { column_name: 'email' },
      { column_name: 'role' },
      { column_name: 'emp_id' },
      { column_name: 'ipAddress' },
      { column_name: 'profilePhoto' },
      { column_name: 'isActive' },
      { column_name: 'createdAt' },
      { column_name: 'updatedAt' },
      { column_name: 'contact_no' }
    ];
    prisma.$queryRawUnsafe
      .mockResolvedValueOnce(staleCols)
      .mockResolvedValueOnce(staleCols);

    prisma.user.findMany.mockResolvedValueOnce([
      { id: 'u1', name: 'ADMIN MASTER', email: 'admin@kulfierp.com', role: 'MAIN_MASTER', empId: 'VTE0001', isActive: true, contactNo: '+91 98401 12345' }
    ]);

    const users = await userRepository.findAll();

    expect(ensureUserEmployeeMasterSchema).toHaveBeenCalledTimes(1);
    const selectArg = prisma.user.findMany.mock.calls[0][0].select;
    expect(selectArg).not.toHaveProperty('username');
    expect(selectArg).not.toHaveProperty('hasAppAccess');
    expect(selectArg.contactNo).toBe(true);
    expect(users).toHaveLength(1);
    expect(users[0].username).toBeNull();
    expect(users[0].hasAppAccess).toBe(true);
  });

  test('findAll recovers cleanly from Prisma P2022 error without returning 500', async () => {
    const fullColRows = [{ column_name: 'username' }, { column_name: 'has_app_access' }, { column_name: 'contact_no' }];
    prisma.$queryRawUnsafe
      .mockResolvedValueOnce(fullColRows)
      .mockResolvedValueOnce([]);

    const p2022 = Object.assign(new Error('The column `User.username` does not exist in the current database.'), { code: 'P2022' });
    prisma.user.findMany
      .mockRejectedValueOnce(p2022)
      .mockResolvedValueOnce([
        { id: 'u1', name: 'ADMIN MASTER', email: 'admin@kulfierp.com', role: 'MAIN_MASTER', empId: 'VTE0001', isActive: true }
      ]);

    const users = await userRepository.findAll();

    expect(prisma.user.findMany).toHaveBeenCalledTimes(2);
    const secondSelect = prisma.user.findMany.mock.calls[1][0].select;
    expect(secondSelect).not.toHaveProperty('username');
    expect(secondSelect).not.toHaveProperty('hasAppAccess');
    expect(users).toHaveLength(1);
    expect(users[0].email).toBe('admin@kulfierp.com');
    expect(users[0].username).toBeNull();
  });

  test('findByUsername safely returns null when username column does not exist', async () => {
    const staleCols = [{ column_name: 'id' }, { column_name: 'email' }];
    prisma.$queryRawUnsafe
      .mockResolvedValueOnce(staleCols)
      .mockResolvedValueOnce(staleCols);

    const found = await userRepository.findByUsername('sales_staff');
    expect(found).toBeNull();
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });

  test('authRepository.findUserByLogin falls back to email-only query if User.username is missing (P2022)', async () => {
    const p2022 = Object.assign(new Error('The column `User.username` does not exist in the current database.'), { code: 'P2022' });
    prisma.user.findFirst
      .mockRejectedValueOnce(p2022)
      .mockResolvedValueOnce({
        id: 'u1',
        name: 'ADMIN MASTER',
        email: 'admin@kulfierp.com',
        passwordHash: 'hash',
        role: 'MAIN_MASTER',
        empId: 'VTE0001',
        profilePhoto: null,
        isActive: true,
        ipAddress: null
      });

    const user = await authRepository.findUserByLogin('admin@kulfierp.com');

    expect(prisma.user.findFirst).toHaveBeenCalledTimes(2);
    expect(prisma.user.findFirst.mock.calls[1][0].where).toEqual({
      email: { equals: 'admin@kulfierp.com', mode: 'insensitive' }
    });
    expect(prisma.user.findFirst.mock.calls[1][0].select).not.toHaveProperty('username');
    expect(user.username).toBeNull();
    expect(user.email).toBe('admin@kulfierp.com');
  });
});
