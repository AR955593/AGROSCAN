const mysql = require('mysql2/promise');
require('dotenv').config();

// Create the connection pool
const db = mysql.createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

// Create tables if not exists
const initDB = async () => {
    try {
        const connection = await db.getConnection();
        console.log(`✅ Connected to MySQL Database: ${process.env.DB_NAME}`);

        // Users table creation with UNIQUE constraints and NEW username field
        const createUserTable = `
            CREATE TABLE IF NOT EXISTS users (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(255) UNIQUE NOT NULL,
                firebase_uid VARCHAR(255) UNIQUE,
                photo_url TEXT,
                role ENUM('farmer', 'seller') NOT NULL,
                email VARCHAR(255) UNIQUE NOT NULL,
                country_code VARCHAR(10) NOT NULL,
                phone VARCHAR(20) UNIQUE NOT NULL,
                password VARCHAR(255) NOT NULL,
                address TEXT,
                village VARCHAR(255),
                district VARCHAR(255),
                state VARCHAR(255),
                farmer_name VARCHAR(255),
                shop_name VARCHAR(255),
                owner_name VARCHAR(255),
                aadhar_number VARCHAR(20) UNIQUE,
                license_no VARCHAR(100) UNIQUE,
                otp_code VARCHAR(10),
                otp_expiry DATETIME,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
        `;
        await connection.query(createUserTable);
        const createOtpTable = `
            CREATE TABLE IF NOT EXISTS pending_otps (
                id INT AUTO_INCREMENT PRIMARY KEY,
                phone VARCHAR(20) UNIQUE NOT NULL,
                otp_code VARCHAR(10) NOT NULL,
                expiry DATETIME NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `;
        await connection.query(createOtpTable);
        console.log('✅ Pending OTPs Table initialized');
        
        connection.release();
    } catch (err) {
        console.error(`❌ MySQL Database Initialization Error: ${err.message}`);
        process.exit(1);
    }
};

module.exports = { db, initDB };
