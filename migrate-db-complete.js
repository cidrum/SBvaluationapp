const Database = require('better-sqlite3');
const path = require('path');

// Create database connection
const db = new Database(path.join(__dirname, 'app.db'));

console.log('🔄 Running complete database migration...');

try {
    // Begin transaction
    db.exec('BEGIN TRANSACTION');

    try {
        // Get existing data
        const existingData = db.prepare('SELECT * FROM google_sheets_config').all();
        console.log(`📊 Found ${existingData.length} existing configurations`);

        // Drop the old table
        console.log('🗑️  Dropping old google_sheets_config table...');
        db.exec('DROP TABLE IF EXISTS google_sheets_config');

        // Recreate table with proper schema
        console.log('📝 Creating new google_sheets_config table with proper schema...');
        db.exec(`
            CREATE TABLE google_sheets_config (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                connection_name TEXT NOT NULL,
                spreadsheet_id TEXT NOT NULL,
                service_account_credentials TEXT NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE,
                UNIQUE(user_id, connection_name)
            )
        `);

        // Create index
        db.exec('CREATE INDEX IF NOT EXISTS idx_google_sheets_user_id ON google_sheets_config(user_id)');

        // Re-insert existing data
        if (existingData.length > 0) {
            console.log('📥 Re-inserting existing data...');
            const insertStmt = db.prepare(`
                INSERT INTO google_sheets_config (id, user_id, connection_name, spreadsheet_id, service_account_credentials, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `);

            for (const row of existingData) {
                insertStmt.run(
                    row.id,
                    row.user_id,
                    row.connection_name || `Connection ${row.id}`,
                    row.spreadsheet_id,
                    row.service_account_credentials,
                    row.created_at,
                    row.updated_at
                );
            }
            console.log(`✅ Re-inserted ${existingData.length} configurations`);
        }

        // Commit transaction
        db.exec('COMMIT');

        console.log('✅ Database migration completed successfully');

    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }

} catch (error) {
    console.error('❌ Migration failed:', error.message);
    process.exit(1);
} finally {
    db.close();
}
