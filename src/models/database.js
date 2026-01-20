const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');
const logger = require('../utils/logger');

// Ensure data directory exists
const dataDir = path.join(__dirname, '../../data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath =
  process.env.DATABASE_PATH === ':memory:'
    ? null
    : process.env.DATABASE_PATH || path.join(dataDir, 'innovate-hub.db');

let db = null;
let SQL = null;
let saveInterval = null;

// Wrapper to provide better-sqlite3 compatible API
class DatabaseWrapper {
  constructor(sqlDb) {
    this.sqlDb = sqlDb;
  }

  prepare(sql) {
    const self = this;
    return {
      run(...params) {
        try {
          self.sqlDb.run(sql, params);
          return {
            changes: self.sqlDb.getRowsModified(),
            lastInsertRowid: self._getLastInsertRowId(),
          };
        } catch (e) {
          e.code = self._mapErrorCode(e);
          throw e;
        }
      },
      get(...params) {
        try {
          const stmt = self.sqlDb.prepare(sql);
          stmt.bind(params);
          if (stmt.step()) {
            const row = stmt.getAsObject();
            stmt.free();
            return row;
          }
          stmt.free();
          return undefined;
        } catch (e) {
          e.code = self._mapErrorCode(e);
          throw e;
        }
      },
      all(...params) {
        try {
          const results = [];
          const stmt = self.sqlDb.prepare(sql);
          stmt.bind(params);
          while (stmt.step()) {
            results.push(stmt.getAsObject());
          }
          stmt.free();
          return results;
        } catch (e) {
          e.code = self._mapErrorCode(e);
          throw e;
        }
      },
    };
  }

  exec(sql) {
    try {
      this.sqlDb.run(sql);
    } catch (e) {
      e.code = this._mapErrorCode(e);
      throw e;
    }
  }

  pragma(pragma) {
    this.sqlDb.run(`PRAGMA ${pragma}`);
  }

  close() {
    if (saveInterval) {
      clearInterval(saveInterval);
      saveInterval = null;
    }
    if (dbPath) {
      // Save to file before closing
      const data = this.sqlDb.export();
      const buffer = Buffer.from(data);
      fs.writeFileSync(dbPath, buffer);
    }
    this.sqlDb.close();
  }

  _getLastInsertRowId() {
    const result = this.sqlDb.exec('SELECT last_insert_rowid() as id');
    return result.length > 0 && result[0].values.length > 0 ? result[0].values[0][0] : 0;
  }

  _mapErrorCode(error) {
    if (error.message.includes('UNIQUE constraint failed')) {
      return 'SQLITE_CONSTRAINT_UNIQUE';
    }
    if (error.message.includes('FOREIGN KEY constraint failed')) {
      return 'SQLITE_CONSTRAINT_FOREIGNKEY';
    }
    return 'SQLITE_ERROR';
  }

  // Auto-save periodically
  _save() {
    if (dbPath) {
      const data = this.sqlDb.export();
      const buffer = Buffer.from(data);
      fs.writeFileSync(dbPath, buffer);
    }
  }
}

// Initialize database synchronously (for compatibility)
const initDatabase = async () => {
  if (db) {
    return db;
  }

  SQL = await initSqlJs();

  let sqlDb;
  if (dbPath && fs.existsSync(dbPath)) {
    // Load existing database
    const buffer = fs.readFileSync(dbPath);
    sqlDb = new SQL.Database(buffer);
    logger.info('Loaded existing database', { path: dbPath });
  } else {
    // Create new database
    sqlDb = new SQL.Database();
    logger.info('Created new database');
  }

  db = new DatabaseWrapper(sqlDb);

  // Enable foreign keys
  db.pragma('foreign_keys = ON');

  // Auto-save every 30 seconds
  if (dbPath && process.env.NODE_ENV !== 'test') {
    saveInterval = setInterval(() => db._save(), 30000);
    saveInterval.unref();
  }

  return db;
};

// Synchronous getter (after initialization)
const getDb = () => {
  if (!db) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return db;
};

// Initialize schema
const initSchema = () => {
  const database = getDb();
  database.exec(`
    -- Users table
    -- Stores all user accounts with role-based access
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('team_lead', 'member')),
      avatar TEXT,
      active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- Projects table
    -- Core project entity that groups all collaboration
    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      project_status TEXT DEFAULT 'active' CHECK (project_status IN ('active', 'archived', 'completed')),
      created_by INTEGER NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (created_by) REFERENCES users(id)
    );

    -- Project Members junction table
    -- Links users to projects with their project-specific role
    CREATE TABLE IF NOT EXISTS project_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      project_role TEXT DEFAULT 'member' CHECK (project_role IN ('owner', 'member')),
      joined_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(project_id, user_id)
    );

    -- Messages table
    -- Real-time chat messages within projects
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      content TEXT NOT NULL,
      message_type TEXT DEFAULT 'text' CHECK (message_type IN ('text', 'system', 'file')),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    -- Files table
    -- Project files with full metadata tracking
    CREATE TABLE IF NOT EXISTS files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      uploaded_by INTEGER NOT NULL,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      file_path TEXT NOT NULL,
      description TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (uploaded_by) REFERENCES users(id)
    );

    -- Indexes for performance
    CREATE INDEX IF NOT EXISTS idx_project_members_project ON project_members(project_id);
    CREATE INDEX IF NOT EXISTS idx_project_members_user ON project_members(user_id);
    CREATE INDEX IF NOT EXISTS idx_messages_project ON messages(project_id);
    CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at);
    CREATE INDEX IF NOT EXISTS idx_files_project ON files(project_id);
    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
  `);

  logger.info('Database schema initialized');
};

// Seed demo data for testing
const seedDemoData = () => {
  const bcrypt = require('bcryptjs');
  const database = getDb();

  // Check if users already exist
  const existingUsers = database.prepare('SELECT COUNT(*) as count FROM users').get();
  if (existingUsers.count > 0) {
    logger.info('Demo data already exists, skipping seed');
    return;
  }

  const passwordHash = bcrypt.hashSync('password123', 10);

  // Create demo users
  const insertUser = database.prepare(`
    INSERT INTO users (email, password_hash, first_name, last_name, role)
    VALUES (?, ?, ?, ?, ?)
  `);

  const teamLead = insertUser.run(
    'lead@innovate.co',
    passwordHash,
    'Sarah',
    'Johnson',
    'team_lead'
  );
  const member1 = insertUser.run('member@innovate.co', passwordHash, 'John', 'Smith', 'member');
  const member2 = insertUser.run('alex@innovate.co', passwordHash, 'Alex', 'Chen', 'member');

  // Create demo project
  const insertProject = database.prepare(`
    INSERT INTO projects (name, description, created_by)
    VALUES (?, ?, ?)
  `);

  const project1 = insertProject.run(
    'Website Redesign',
    'Complete overhaul of the company website with modern design and improved UX',
    teamLead.lastInsertRowid
  );

  const project2 = insertProject.run(
    'Mobile App Development',
    'Native mobile application for iOS and Android platforms',
    teamLead.lastInsertRowid
  );

  // Add members to projects
  const insertMember = database.prepare(`
    INSERT INTO project_members (project_id, user_id, project_role)
    VALUES (?, ?, ?)
  `);

  insertMember.run(project1.lastInsertRowid, teamLead.lastInsertRowid, 'owner');
  insertMember.run(project1.lastInsertRowid, member1.lastInsertRowid, 'member');
  insertMember.run(project1.lastInsertRowid, member2.lastInsertRowid, 'member');
  insertMember.run(project2.lastInsertRowid, teamLead.lastInsertRowid, 'owner');
  insertMember.run(project2.lastInsertRowid, member1.lastInsertRowid, 'member');

  // Add demo messages
  const insertMessage = database.prepare(`
    INSERT INTO messages (project_id, user_id, content, message_type)
    VALUES (?, ?, ?, ?)
  `);

  insertMessage.run(
    project1.lastInsertRowid,
    teamLead.lastInsertRowid,
    "Welcome to the Website Redesign project! Let's get started.",
    'text'
  );
  insertMessage.run(
    project1.lastInsertRowid,
    member1.lastInsertRowid,
    "Excited to be part of this! I'll start on the wireframes.",
    'text'
  );
  insertMessage.run(
    project1.lastInsertRowid,
    member2.lastInsertRowid,
    'I can help with the frontend development once designs are ready.',
    'text'
  );

  // Save to disk
  database._save();

  logger.info('Demo data seeded successfully');
  logger.info('Test credentials:', {
    teamLead: 'lead@innovate.co / password123',
    member: 'member@innovate.co / password123',
  });
};

// Export a proxy that lazily gets db
module.exports = {
  get db() {
    return getDb();
  },
  initDatabase,
  initSchema,
  seedDemoData,
};
