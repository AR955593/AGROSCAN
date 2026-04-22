const { db } = require('./src/config/db');

async function removeColumns() {
    try {
        const [columns] = await db.query('DESCRIBE users');
        const colNames = columns.map(col => col.Field);
        
        const queries = [];
        if (colNames.includes('farmer_id')) queries.push('DROP COLUMN farmer_id');
        if (colNames.includes('seller_id')) queries.push('DROP COLUMN seller_id');

        if (queries.length > 0) {
            console.log('Removing farmer_id and seller_id from SQL table...');
            await db.query(`ALTER TABLE users ${queries.join(', ')}`);
            console.log('✅ Success: Columns removed. Now using "username" as the main identifier.');
        } else {
            console.log('✅ Info: Columns already removed.');
        }
        process.exit(0);
    } catch (err) {
        console.error('❌ Migration Error:', err.message);
        process.exit(1);
    }
}

removeColumns();
