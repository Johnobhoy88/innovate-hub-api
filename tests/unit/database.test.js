const _path = require('path');
const _fs = require('fs');

// Mock fs
jest.mock('fs', () => ({
  existsSync: jest.fn().mockReturnValue(false),
  mkdirSync: jest.fn(),
  writeFileSync: jest.fn(),
  readFileSync: jest.fn().mockReturnValue(Buffer.from('')),
}));

// Mock sql.js
jest.mock('sql.js', () => {
  return jest.fn().mockResolvedValue({
    Database: jest.fn()
  });
});

describe('Database Wrapper Unit Tests', () => {
  let databaseModule;
  let database;
  let mockSqlDb; // The inner mock object

  beforeAll(async () => {
    jest.resetModules();
    process.env.DATABASE_PATH = './test.db';
    process.env.NODE_ENV = 'test';
    
    // Require module
    databaseModule = require('../../src/models/database');
    
    // We need to intercept the creation of the SQL.Database
    const SQL = await require('sql.js')();
    SQL.Database.mockImplementation(() => {
      return {
        run: jest.fn(),
        prepare: jest.fn(),
        exec: jest.fn(),
        export: jest.fn(),
        close: jest.fn(),
        getRowsModified: jest.fn()
      };
    });

    database = await databaseModule.initDatabase();
    mockSqlDb = database.sqlDb;
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('Wrapper Methods', () => {
    it('should execute run() and return changes', () => {
      // Configure specific return values on the captured mock instance
      mockSqlDb.run.mockImplementation(() => {});
      mockSqlDb.exec.mockReturnValue([{ values: [[123]] }]);
      mockSqlDb.getRowsModified.mockReturnValue(1);

      const result = database.prepare('INSERT INTO test VALUES (?)').run('val');
      
      expect(mockSqlDb.run).toHaveBeenCalledWith('INSERT INTO test VALUES (?)', ['val']);
      expect(result).toEqual({ changes: 1, lastInsertRowid: 123 });
    });

    it('should handle errors in run()', () => {
      mockSqlDb.run.mockImplementation(() => {
        throw new Error('UNIQUE constraint failed: users.email');
      });

      expect(() => {
        database.prepare('INSERT INTO users VALUES (?)').run('duplicate');
      }).toThrow('UNIQUE constraint failed');
    });

    it('should execute get() and return a row', () => {
      const mockStmt = {
        bind: jest.fn(),
        step: jest.fn().mockReturnValue(true),
        getAsObject: jest.fn().mockReturnValue({ id: 1, name: 'Test' }),
        free: jest.fn()
      };
      mockSqlDb.prepare.mockReturnValue(mockStmt);

      const result = database.prepare('SELECT * FROM test WHERE id = ?').get(1);

      expect(mockSqlDb.prepare).toHaveBeenCalledWith('SELECT * FROM test WHERE id = ?');
      expect(mockStmt.bind).toHaveBeenCalledWith([1]);
      expect(result).toEqual({ id: 1, name: 'Test' });
      expect(mockStmt.free).toHaveBeenCalled();
    });

    it('should return undefined if get() finds no rows', () => {
      const mockStmt = {
        bind: jest.fn(),
        step: jest.fn().mockReturnValue(false),
        free: jest.fn()
      };
      mockSqlDb.prepare.mockReturnValue(mockStmt);

      const result = database.prepare('SELECT * FROM test WHERE id = ?').get(999);

      expect(result).toBeUndefined();
      expect(mockStmt.free).toHaveBeenCalled();
    });

    it('should handle errors in get()', () => {
      mockSqlDb.prepare.mockImplementation(() => {
        throw new Error('SQL error');
      });

      expect(() => {
        database.prepare('SELECT * FROM broken').get();
      }).toThrow('SQL error');
    });

    it('should execute all() and return multiple rows', () => {
      const mockStmt = {
        bind: jest.fn(),
        step: jest.fn()
          .mockReturnValueOnce(true)
          .mockReturnValueOnce(true)
          .mockReturnValueOnce(false),
        getAsObject: jest.fn()
          .mockReturnValueOnce({ id: 1 })
          .mockReturnValueOnce({ id: 2 }),
        free: jest.fn()
      };
      mockSqlDb.prepare.mockReturnValue(mockStmt);

      const results = database.prepare('SELECT * FROM test').all();

      expect(results).toHaveLength(2);
      expect(results[0]).toEqual({ id: 1 });
      expect(results[1]).toEqual({ id: 2 });
      expect(mockStmt.free).toHaveBeenCalled();
    });

    it('should execute exec()', () => {
      database.exec('CREATE TABLE test (id INT)');
      expect(mockSqlDb.run).toHaveBeenCalledWith('CREATE TABLE test (id INT)');
    });

    it('should handle errors in exec()', () => {
      mockSqlDb.run.mockImplementation(() => {
        throw new Error('Syntax error');
      });
      expect(() => database.exec('BAD SQL')).toThrow('Syntax error');
    });

    it('should execute pragma()', () => {
      database.pragma('foreign_keys = ON');
      expect(mockSqlDb.run).toHaveBeenCalledWith('PRAGMA foreign_keys = ON');
    });
  });

  describe('Error Mapping', () => {
    it('should map UNIQUE constraint errors', () => {
      mockSqlDb.run.mockImplementation(() => {
        throw new Error('UNIQUE constraint failed: table.col');
      });

      try {
        database.prepare('INSERT').run();
      } catch (e) {
        expect(e.code).toBe('SQLITE_CONSTRAINT_UNIQUE');
      }
    });

    it('should map FOREIGN KEY constraint errors', () => {
      mockSqlDb.run.mockImplementation(() => {
        throw new Error('FOREIGN KEY constraint failed');
      });

      try {
        database.prepare('INSERT').run();
      } catch (e) {
        expect(e.code).toBe('SQLITE_CONSTRAINT_FOREIGNKEY');
      }
    });

    it('should map generic SQL errors', () => {
      mockSqlDb.run.mockImplementation(() => {
        throw new Error('Some other error');
      });

      try {
        database.prepare('INSERT').run();
      } catch (e) {
        expect(e.code).toBe('SQLITE_ERROR');
      }
    });
  });

  describe('Persistence', () => {
    it('should call sqlDb.close on close', () => {
      // Mock export to return a buffer/array
      mockSqlDb.export.mockReturnValue(new Uint8Array([1, 2, 3]));

      database.close();

      // Verify the underlying SQL database close was called
      expect(mockSqlDb.close).toHaveBeenCalled();
    });
  });
});