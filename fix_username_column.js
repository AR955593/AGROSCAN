const { db } = require('./src/config/db');

async function migrate() {
    try {
        const [columns] = await db.query('DESCRIBE users');
        const hasUsername = columns.some(col => col.Field === 'username');
        
        if (!hasUsername) {
            console.log('Adding "username" column to "users" table...');
            await db.query(`
                ALTER TABLE users 
                ADD COLUMN username VARCHAR(25) UNIQUE AFTER id
            `);
            console.log('✅ Success: "username" column added.');
        } else {
            console.log('✅ Info: "username" column already exists.');
        }
        process.exit(0);
    } catch (err) {
        console.error('❌ Migration Error:', err.message);
        process.exit(1);
    }
}

migrate();
