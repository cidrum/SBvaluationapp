const Database = require('better-sqlite3');
const path = require('path');
const crypto = require('crypto');

// Create database connection
const db = new Database(path.join(__dirname, 'app.db'));

// Create tables
db.exec(`
    CREATE TABLE IF NOT EXISTS app_users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        email TEXT,
        reset_token TEXT,
        reset_token_expires INTEGER,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        last_login DATETIME
    );

    CREATE INDEX IF NOT EXISTS idx_app_users_username ON app_users(username);
    CREATE INDEX IF NOT EXISTS idx_app_users_reset_token ON app_users(reset_token);

    CREATE TABLE IF NOT EXISTS google_sheets_config (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        connection_name TEXT NOT NULL,
        spreadsheet_id TEXT NOT NULL,
        service_account_credentials TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE,
        UNIQUE(user_id, connection_name)
    );

    CREATE INDEX IF NOT EXISTS idx_google_sheets_user_id ON google_sheets_config(user_id);

    CREATE TABLE IF NOT EXISTS scheduled_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        sheet_config_id INTEGER NOT NULL,
        schedule_time TEXT NOT NULL,
        column_mapping TEXT NOT NULL,
        process_all_sheets INTEGER DEFAULT 0,
        selected_sheets TEXT,
        is_active INTEGER DEFAULT 1,
        last_run DATETIME,
        next_run DATETIME,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE,
        FOREIGN KEY (sheet_config_id) REFERENCES google_sheets_config(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_user_id ON scheduled_jobs(user_id);
    CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_next_run ON scheduled_jobs(next_run);

    CREATE TABLE IF NOT EXISTS valuation_lookup (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_number TEXT NOT NULL UNIQUE,
        description TEXT,
        avg_cost REAL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_valuation_item_number ON valuation_lookup(item_number);
`);

// Add email notification columns to scheduled_jobs if they don't exist
try {
    db.exec(`
        ALTER TABLE scheduled_jobs ADD COLUMN run_in_background INTEGER DEFAULT 0;
    `);
    console.log('✅ Added run_in_background column to scheduled_jobs table');
} catch (e) {
    // Column already exists, ignore
}

try {
    db.exec(`
        ALTER TABLE scheduled_jobs ADD COLUMN notification_email TEXT;
    `);
    console.log('✅ Added notification_email column to scheduled_jobs table');
} catch (e) {
    // Column already exists, ignore
}

// Hash password function
function hashPassword(password) {
    return crypto.createHash('sha256').update(password).digest('hex');
}

// Database functions for authentication
const getUserByUsername = db.prepare('SELECT * FROM app_users WHERE username = ?');
const getUserById = db.prepare('SELECT * FROM app_users WHERE id = ?');
const createAppUser = db.prepare(`
    INSERT INTO app_users (username, password_hash, email)
    VALUES (?, ?, ?)
    RETURNING id, username, email, created_at
`);
const updateLastLogin = db.prepare('UPDATE app_users SET last_login = CURRENT_TIMESTAMP WHERE id = ?');
const setResetToken = db.prepare(`
    UPDATE app_users
    SET reset_token = ?, reset_token_expires = ?
    WHERE username = ? OR email = ?
`);
const getUserByResetToken = db.prepare(`
    SELECT * FROM app_users
    WHERE reset_token = ? AND reset_token_expires > ?
`);
const updatePassword = db.prepare(`
    UPDATE app_users
    SET password_hash = ?, reset_token = NULL, reset_token_expires = NULL
    WHERE id = ?
`);
const clearResetToken = db.prepare(`
    UPDATE app_users
    SET reset_token = NULL, reset_token_expires = NULL
    WHERE id = ?
`);

// Database functions for Google Sheets configuration
const getAllGoogleSheetsConfigs = db.prepare('SELECT * FROM google_sheets_config WHERE user_id = ? ORDER BY created_at DESC');
const getGoogleSheetsConfigById = db.prepare('SELECT * FROM google_sheets_config WHERE id = ? AND user_id = ?');
const saveGoogleSheetsConfig = db.prepare(`
    INSERT INTO google_sheets_config (user_id, connection_name, spreadsheet_id, service_account_credentials, updated_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(user_id, connection_name) DO UPDATE SET
        spreadsheet_id = excluded.spreadsheet_id,
        service_account_credentials = excluded.service_account_credentials,
        updated_at = CURRENT_TIMESTAMP
    RETURNING *
`);
const deleteGoogleSheetsConfig = db.prepare('DELETE FROM google_sheets_config WHERE id = ? AND user_id = ?');

// Database functions for scheduled jobs
const getAllScheduledJobs = db.prepare(`
    SELECT sj.*, gsc.connection_name, gsc.spreadsheet_id
    FROM scheduled_jobs sj
    JOIN google_sheets_config gsc ON sj.sheet_config_id = gsc.id
    WHERE sj.user_id = ?
    ORDER BY sj.schedule_time ASC
`);
const getScheduledJobById = db.prepare('SELECT * FROM scheduled_jobs WHERE id = ? AND user_id = ?');
const getActiveScheduledJobs = db.prepare(`
    SELECT sj.*, gsc.service_account_credentials, gsc.spreadsheet_id
    FROM scheduled_jobs sj
    JOIN google_sheets_config gsc ON sj.sheet_config_id = gsc.id
    WHERE sj.is_active = 1 AND sj.next_run <= datetime('now')
`);
const createScheduledJob = db.prepare(`
    INSERT INTO scheduled_jobs (user_id, sheet_config_id, schedule_time, column_mapping, process_all_sheets, selected_sheets, run_in_background, notification_email, next_run, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    RETURNING *
`);
const updateScheduledJob = db.prepare(`
    UPDATE scheduled_jobs
    SET schedule_time = ?, column_mapping = ?, process_all_sheets = ?, selected_sheets = ?, is_active = ?, run_in_background = ?, notification_email = ?, next_run = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND user_id = ?
`);
const updateScheduledJobLastRun = db.prepare(`
    UPDATE scheduled_jobs
    SET last_run = datetime('now'), next_run = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
`);
const deleteScheduledJob = db.prepare('DELETE FROM scheduled_jobs WHERE id = ? AND user_id = ?');

// Database functions for valuation lookup
const getValuationByItem = db.prepare('SELECT * FROM valuation_lookup WHERE item_number = ?');
const insertValuation = db.prepare(`
    INSERT OR REPLACE INTO valuation_lookup (item_number, description, avg_cost, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
`);
const clearValuationLookup = db.prepare('DELETE FROM valuation_lookup');
const getValuationCount = db.prepare('SELECT COUNT(*) as count FROM valuation_lookup');

// Initialize default admin user if no users exist
const userCount = db.prepare('SELECT COUNT(*) as count FROM app_users').get();
if (userCount.count === 0) {
    console.log('📝 Creating default admin user...');
    createAppUser.run('admin', hashPassword('password'), null);
    console.log('✅ Default admin user created (username: admin, password: password)');
}

module.exports = {
    db,
    hashPassword,
    getUserByUsername,
    getUserById,
    createAppUser,
    updateLastLogin,
    setResetToken,
    getUserByResetToken,
    updatePassword,
    clearResetToken,
    getAllGoogleSheetsConfigs,
    getGoogleSheetsConfigById,
    saveGoogleSheetsConfig,
    deleteGoogleSheetsConfig,
    getAllScheduledJobs,
    getScheduledJobById,
    getActiveScheduledJobs,
    createScheduledJob,
    updateScheduledJob,
    updateScheduledJobLastRun,
    deleteScheduledJob,
    getValuationByItem,
    insertValuation,
    clearValuationLookup,
    getValuationCount
};
