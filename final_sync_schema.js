const { db } = require('./src/config/db');

async function migrate() {
    try {
        const [columns] = await db.query('DESCRIBE users');
        const colNames = columns.map(col => col.Field);
        
        const queries = [];
        
        if (!colNames.includes('village')) queries.push('ADD COLUMN village VARCHAR(255) AFTER address');
        if (!colNames.includes('district')) queries.push('ADD COLUMN district VARCHAR(255) AFTER village');
        if (!colNames.includes('state')) queries.push('ADD COLUMN state VARCHAR(255) AFTER district');
        if (!colNames.includes('photo_url')) queries.push('ADD COLUMN photo_url TEXT AFTER firebase_uid');

        if (queries.length > 0) {
            console.log('Syncing SQL schema with registrations data...');
            await db.query(`ALTER TABLE users ${queries.join(', ')}`);
            console.log('✅ Success: SQL table is now fully synced with all fields.');
        } else {
            console.log('✅ Info: All columns already exist.');
        }
        process.exit(0);
    } catch (err) {
        console.error('❌ Migration Error:', err.message);
        process.exit(1);
    }
}

migrate();
