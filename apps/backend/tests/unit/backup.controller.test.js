const { getBackups, createBackup, restoreBackup, deleteBackup, _internals } = require('../../src/modules/backup/backup.controller');
const fs = require('fs');
const child_process = require('child_process');

jest.mock('fs');
jest.mock('child_process', () => ({
    exec: jest.fn((cmd, cb) => cb(null, 'stdout', 'stderr'))
}));

describe('Backup Controller Unit Tests', () => {
    let mockReq, mockRes;

    beforeEach(() => {
        mockReq = {
            user: { role: 'MAIN_MASTER', name: 'admin', email: 'admin@test.com' },
            params: {}
        };
        mockRes = {
            status: jest.fn().mockReturnThis(),
            json: jest.fn()
        };
        jest.clearAllMocks();
        
        // Mock fs functions
        fs.existsSync.mockReturnValue(true);
        fs.readdirSync.mockReturnValue(['test_backup.sql']);
        fs.statSync.mockReturnValue({
            size: 1024,
            birthtime: new Date('2026-05-19T10:00:00Z')
        });
        
        // Mock environment
        process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/testdb?schema=public';
    });

    describe('getBackups', () => {
        it('should return a list of backups successfully', () => {
            getBackups(mockReq, mockRes);
            expect(fs.readdirSync).toHaveBeenCalled();
            expect(mockRes.json).toHaveBeenCalledWith(
                expect.objectContaining({
                    success: true,
                    data: expect.any(Array)
                })
            );
        });
    });

    describe('createBackup', () => {
        it('should create a backup successfully for MAIN_MASTER', async () => {
            await createBackup(mockReq, mockRes);
            expect(child_process.exec).toHaveBeenCalled();
            // Verify dbUrl was cleaned and column-inserts + duplicate prevention flags used
            const execCall = child_process.exec.mock.calls[0][0];
            expect(execCall).not.toContain('?schema=public');
            expect(execCall).toContain('--column-inserts');
            expect(execCall).toContain('--on-conflict-do-nothing');
            expect(mockRes.json).toHaveBeenCalledWith(
                expect.objectContaining({ success: true, message: 'Backup created successfully' })
            );
        });

        it('should deny access if user is not MAIN_MASTER', async () => {
            mockReq.user.role = 'SUPERVISOR';
            await createBackup(mockReq, mockRes);
            expect(mockRes.status).toHaveBeenCalledWith(403);
            expect(mockRes.json).toHaveBeenCalledWith(
                expect.objectContaining({ success: false, message: 'Access denied. Only MAIN_MASTER can perform backups.' })
            );
        });
    });

    describe('restoreBackup', () => {
        it('should restore a backup successfully', async () => {
            mockReq.params.filename = 'test_backup.sql';
            await restoreBackup(mockReq, mockRes);
            expect(child_process.exec).toHaveBeenCalled();
            expect(mockRes.json).toHaveBeenCalledWith(
                expect.objectContaining({ success: true, message: 'Database restored successfully (duplicates ignored)' })
            );
        });

        it('should return 404 if backup file does not exist', async () => {
            mockReq.params.filename = 'missing.sql';
            fs.existsSync.mockReturnValue(false);
            await restoreBackup(mockReq, mockRes);
            expect(mockRes.status).toHaveBeenCalledWith(404);
            expect(mockRes.json).toHaveBeenCalledWith(
                expect.objectContaining({ success: false, message: 'Backup file not found' })
            );
        });
    });

    describe('deleteBackup', () => {
        it('should delete a backup successfully', async () => {
            mockReq.params.filename = 'test_backup.sql';
            await deleteBackup(mockReq, mockRes);
            expect(fs.unlinkSync).toHaveBeenCalled();
            expect(mockRes.json).toHaveBeenCalledWith(
                expect.objectContaining({ success: true, message: 'Backup deleted successfully' })
            );
        });
    });

    describe('SQL idempotent restore helpers', () => {
        it('should split multi-line strings with semicolons safely', () => {
            const sql = `CREATE TABLE public."Note" ("id" text, "body" text);\nINSERT INTO public."Note" ("id", "body") VALUES ('1', 'line1; still same row\nline2');`;
            const stmts = _internals.splitSqlStatements(sql);
            expect(stmts).toHaveLength(2);
            expect(stmts[1]).toContain('line1; still same row');
        });

        it('should rewrite columnless INSERTs using CREATE TABLE metadata and enforce ON CONFLICT DO NOTHING', () => {
            const sql = `
CREATE TABLE public."UOM" (
    "id" text NOT NULL,
    "name" text NOT NULL
);
INSERT INTO public."UOM" VALUES ('u1', 'KG');
SELECT pg_catalog.setval('public.old_seq', 1, true);
`;
            const { script, insertCount } = _internals.buildIdempotentRestoreScript(sql);
            expect(insertCount).toBe(1);
            expect(script).toContain('SET LOCAL session_replication_role = \'replica\';');
            expect(script).toContain('INSERT INTO public."UOM" ("id", "name") VALUES (\'u1\', \'KG\') ON CONFLICT DO NOTHING;');
            expect(script).not.toContain('old_seq');
            expect(script).toContain('pg_depend');
        });

        it('should preserve INSERT statements preceded by multiple empty-table pg_dump comment blocks', () => {
            const sql = `
--
-- Data for Name: EmptyTable1; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: EmptyTable2; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public."Note" ("id", "body") VALUES ('n1', 'hello') ON CONFLICT DO NOTHING;
`;
            const { insertCount, script } = _internals.buildIdempotentRestoreScript(sql);
            expect(insertCount).toBe(1);
            expect(script).toContain('INSERT INTO public."Note" ("id", "body") VALUES (\'n1\', \'hello\') ON CONFLICT DO NOTHING;');
        });

        it('should reject path traversal filenames on restore', async () => {
            mockReq.params.filename = '../secret.sql';
            await restoreBackup(mockReq, mockRes);
            expect(mockRes.status).toHaveBeenCalledWith(400);
            expect(mockRes.json).toHaveBeenCalledWith(
                expect.objectContaining({ success: false, message: 'Invalid backup filename' })
            );
        });
    });
});
