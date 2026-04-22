const { db } = require('./src/config/db');

async function fixCountryCodes() {
    try {
        console.log('🔄 Starting Database Cleanup: Fixing ++91 to +91');
        
        // Update users table
        const [result] = await db.query(
            "UPDATE users SET country_code = '+91' WHERE country_code = '++91'"
        );
        
        console.log(`✅ Success! Updated ${result.affectedRows} users.`);
        
        // Verify
        const [remaining] = await db.query(
            "SELECT count(*) as count FROM users WHERE country_code = '++91'"
        );
        
        if (remaining[0].count === 0) {
            console.log('✨ All clear! No more ++91 entries found.');
        } else {
            console.log(`⚠️ Warning: ${remaining[0].count} entries still remain.`);
        }
        
    } catch (err) {
        console.error('❌ Error fixing database:', err.message);
    } finally {
        process.exit(0);
    }
}

fixCountryCodes();
