const { db } = require('./src/config/db');

async function check() {
    try {
        const [rows] = await db.query('DESCRIBE users');
        console.log('Columns:', rows.map(r => r.Field).join(', '));
        process.exit(0);
    } catch (err) {
        console.error('Error:', err.message);
        process.exit(1);
    }
}

check();
