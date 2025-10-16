const Database = require('better-sqlite3');
const path = require('path');

// Create database connection
const db = new Database(path.join(__dirname, 'app.db'));

console.log('🔄 Running database migration...');

try {
    // Check if connection_name column exists
    const tableInfo = db.pragma('table_info(google_sheets_config)');
    const hasConnectionName = tableInfo.some(col => col.name === 'connection_name');

    if (!hasConnectionName) {
        console.log('📝 Adding connection_name column to google_sheets_config table...');

        // Begin transaction
        db.exec('BEGIN TRANSACTION');

        try {
            // Add the connection_name column with a default value
            db.exec(`ALTER TABLE google_sheets_config ADD COLUMN connection_name TEXT NOT NULL DEFAULT 'Default Connection'`);

            // Update existing rows to have unique connection names based on their ID
            const rows = db.prepare('SELECT id FROM google_sheets_config').all();
            const updateStmt = db.prepare('UPDATE google_sheets_config SET connection_name = ? WHERE id = ?');

            for (const row of rows) {
                updateStmt.run(`Connection ${row.id}`, row.id);
            }

            // Commit transaction
            db.exec('COMMIT');

            console.log('✅ Successfully added connection_name column and updated existing records');
        } catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
    } else {
        console.log('✅ connection_name column already exists, no migration needed');
    }

    console.log('✅ Database migration completed successfully');

} catch (error) {
    console.error('❌ Migration failed:', error.message);
    process.exit(1);
} finally {
    db.close();
}
