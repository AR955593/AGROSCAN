const { db } = require('../config/db');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { validationResult } = require('express-validator');
const axios = require('axios');

// ── SMS Helper: Send OTP via Fast2SMS ──
async function sendSmsOtp(phone, otp) {
    const apiKey = process.env.FAST2SMS_API_KEY;
    // If no API key configured, just log (dev mode)
    if (!apiKey || apiKey === 'YOUR_FAST2SMS_KEY') {
        console.log(`📱 [DEV] OTP for ${phone}: ${otp}`);
        return false; // Indicates SMS not sent but OTP generated
    }
    try {
        // Remove country code for Fast2SMS (it expects 10-digit Indian number)
        const mobileNumber = phone.replace(/^\+91/, '').replace(/^91/, '').slice(-10);
        const response = await axios.get('https://www.fast2sms.com/dev/bulkV2', {
            params: {
                authorization: apiKey,
                variables_values: otp,
                route: 'otp',
                numbers: mobileNumber,
            },
            timeout: 8000,
        });
        if (response.data?.return === true) {
            console.log(`✅ SMS sent to ${phone}`);
            return true;
        }
        console.log(`⚠️ Fast2SMS response:`, response.data);
        return false;
    } catch (err) {
        console.error('Fast2SMS Error:', err.message);
        return false;
    }
}

// ── JWT Helper ──
const generateToken = (id) =>
    jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRE || '30d' });

// In-memory OTP rate limiting (phone → { count, firstAttempt })
// For production use Redis
const otpRateMap = new Map();
const OTP_MAX_ATTEMPTS = 5;      // Max OTP sends per phone per hour
const OTP_VERIFY_MAX  = 5;       // Max verify attempts before locking
const verifyAttemptMap = new Map();

// ============================================================
// @route   POST /api/register
// ============================================================
exports.register = async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({ success: false, errors: errors.array() });
        }

        let {
            username, role, email, countryCode, phoneNumber, password, address,
            village, district, state, photoUrl,
            firebaseUid, farmerName,
            shopName, ownerName, aadharNumber, licenseNo
        } = req.body;

        // Normalize country code (e.g., ++91 -> +91)
        if (countryCode) countryCode = countryCode.replace(/^\++/, '+');

        // Username validation
        const usernameRegex = /^(?=.*[a-zA-Z])(?=.*[0-9])[a-zA-Z0-9._$]{2,20}$/;
        if (!username || !usernameRegex.test(username)) {
            return res.status(400).json({
                success: false,
                message: 'Username must contain both letters and digits (e.g. Kisan01). Max 20 chars.'
            });
        }

        // Duplicate check
        let sql_check = 'SELECT id FROM users WHERE username = ? OR email = ? OR phone = ?';
        let check_vals = [username, email, phoneNumber];
        if (firebaseUid) {
            sql_check += ' OR firebase_uid = ?';
            check_vals.push(firebaseUid);
        }
        const [existingGlobal] = await db.query(sql_check, check_vals);
        if (existingGlobal.length > 0) {
            return res.status(400).json({ success: false, message: 'Username, Email, or Phone already registered.' });
        }

        // Aadhar uniqueness
        const [existingAadhar] = await db.query('SELECT id FROM users WHERE aadhar_number = ?', [aadharNumber]);
        if (existingAadhar.length > 0) {
            return res.status(400).json({ success: false, message: 'Aadhar number already registered.' });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const sql = `
            INSERT INTO users (
                username, role, email, country_code, phone, password, address,
                village, district, state, photo_url, firebase_uid,
                farmer_name, shop_name, owner_name, aadhar_number, license_no
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `;
        const values = [
            username, role, email, countryCode, phoneNumber, hashedPassword, address,
            village || null, district || null, state || null, photoUrl || null,
            firebaseUid || null, farmerName || null,
            shopName || null, ownerName || null, aadharNumber || null, licenseNo || null
        ];
        const [result] = await db.query(sql, values);
        const newUserId = result.insertId;

        console.log(`✅ ${role} registered: ${username}`);
        const userResponse = { ...req.body };
        delete userResponse.password;

        res.status(201).json({
            success: true,
            token: generateToken(newUserId),
            data: { id: newUserId, username, role, email, ...userResponse }
        });
    } catch (err) {
        console.error('Registration Error:', err.message);
        res.status(500).json({ success: false, message: 'Registration failed: ' + err.message });
    }
};

// ============================================================
// @route   POST /api/login-email  (Email, Username, or Phone + Password)
// ============================================================
exports.loginEmail = async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password)
        return res.status(400).json({ success: false, message: 'Identifier and password are required.' });
    try {
        let identifier = email;
        // Normalize identifier if it looks like a phone number
        if (identifier.startsWith('+') || /^\d{10,}$/.test(identifier)) {
            identifier = identifier.replace(/^\++/, '+').slice(-10);
        }

        // Search by email, username, OR phone (last 10 digits)
        const [users] = await db.query(
            'SELECT * FROM users WHERE email = ? OR username = ? OR phone = ?',
            [email, email, identifier]
        );
        if (users.length === 0)
            return res.status(401).json({ success: false, message: 'Invalid credentials.' });

        const user = users[0];
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch)
            return res.status(401).json({ success: false, message: 'Invalid credentials.' });

        const { password: _, otp_code, otp_expiry, ...safeUser } = user;
        res.status(200).json({ success: true, token: generateToken(user.id), data: safeUser });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

// ============================================================
// @route   POST /api/login-id  (Username + Password or phone OTP bypass)
// ============================================================
exports.loginId = async (req, res) => {
    const { id, password } = req.body;
    if (!id || !password)
        return res.status(400).json({ success: false, message: 'ID and password are required.' });

    try {
        let user;
        let identifier = id;
        if (identifier.startsWith('+') || /^\d{10,}$/.test(identifier)) {
            identifier = identifier.replace(/^\++/, '+').slice(-10);
        }

        if (password === 'phone_otp_verified') {
            const [users] = await db.query('SELECT * FROM users WHERE phone = ?', [identifier]);
            if (users.length === 0)
                return res.status(404).json({ success: false, message: 'Phone number not registered.' });
            user = users[0];
        } else {
            // Search by username or phone or email
            const [users] = await db.query(
                'SELECT * FROM users WHERE username = ? OR phone = ? OR email = ?',
                [id, identifier, id]
            );
            if (users.length === 0)
                return res.status(401).json({ success: false, message: 'Invalid credentials.' });
            user = users[0];
            const isMatch = await bcrypt.compare(password, user.password);
            if (!isMatch)
                return res.status(401).json({ success: false, message: 'Invalid credentials.' });
        }
        const { password: _, otp_code, otp_expiry, ...safeUser } = user;
        res.status(200).json({ success: true, token: generateToken(user.id), data: safeUser });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

// ============================================================
// @route   POST /api/send-otp
// Features: Rate limiting (5 per hour), 6-digit OTP, 5-min expiry
// ============================================================
exports.sendOtp = async (req, res) => {
    let { phone, countryCode, phoneNumber } = req.body;

    // Normalize: e.g. ++91... -> +91...
    if (phone) phone = phone.replace(/^\++/, '+');
    if (countryCode) countryCode = countryCode.replace(/^\++/, '+');
    // Robust phone parsing (prioritize phoneNumber if sent directly)
    if (phone && !phoneNumber) {
        // Remove all spaces and normalize +
        phone = phone.replace(/\s+/g, '').replace(/^\++/, '+');
        
        if (phone.startsWith('+')) {
            // Logic: phone is always last 10 digits, country code is the rest
            phoneNumber = phone.slice(-10);
            countryCode = phone.replace(phoneNumber, '');
        } else {
            phoneNumber = phone;
            countryCode = '';
        }
    }

    if (!phoneNumber)
        return res.status(400).json({ success: false, message: 'Phone number is required.' });

    // ── Rate Limiting ──
    const now = Date.now();
    const rateKey = `${countryCode}${phoneNumber}`;
    const rateData = otpRateMap.get(rateKey) || { count: 0, firstAttempt: now };

    // Reset window every 60 minutes
    if (now - rateData.firstAttempt > 60 * 60 * 1000) {
        otpRateMap.set(rateKey, { count: 0, firstAttempt: now });
    } else if (rateData.count >= OTP_MAX_ATTEMPTS) {
        const waitMins = Math.ceil((60 * 60 * 1000 - (now - rateData.firstAttempt)) / 60000);
        return res.status(429).json({
            success: false,
            message: `Too many OTP requests. Try again in ${waitMins} minute(s).`
        });
    }

    try {
        // Generate 6-digit OTP
        const otp = String(Math.floor(100000 + Math.random() * 900000));
        const expiryMinutes = 5;

        // Check if phone is registered
        const [users] = await db.query('SELECT id FROM users WHERE phone = ?', [phoneNumber]);
        
        if (users.length > 0) {
            // User exists, update users table
            await db.query(
                'UPDATE users SET otp_code = ?, otp_expiry = DATE_ADD(NOW(), INTERVAL ? MINUTE) WHERE phone = ?',
                [otp, expiryMinutes, phoneNumber]
            );
        } else {
            // User not registered, use pending_otps table
            // Use INSERT INTO ... ON DUPLICATE KEY UPDATE to handle retries
            await db.query(
                'INSERT INTO pending_otps (phone, otp_code, expiry) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE)) ON DUPLICATE KEY UPDATE otp_code = VALUES(otp_code), expiry = VALUES(expiry)',
                [phoneNumber, otp, expiryMinutes]
            );
        }

        // Update rate map
        otpRateMap.set(rateKey, {
            count: (rateData.count || 0) + 1,
            firstAttempt: rateData.firstAttempt
        });

        // Reset verify attempts on new OTP
        verifyAttemptMap.delete(rateKey);

        // 📱 Send SMS via Fast2SMS (non-blocking)
        const fullPhone = `${countryCode}${phoneNumber}`;
        const smsSent = await sendSmsOtp(fullPhone, otp);

        res.status(200).json({
            success: true,
            message: 'OTP sent to your Registered Mobile Number. Valid for ' + expiryMinutes + ' minutes.'
        });
    } catch (err) {
        console.error('Send OTP Error:', err.message);
        res.status(500).json({ success: false, message: 'Failed to send OTP. Please try again.' });
    }
};

// ============================================================
// @route   POST /api/verify-otp
// Features: Instant response, max retry lock, auto-clear on success
// ============================================================
exports.verifyOtp = async (req, res) => {
    let { phone, phoneNumber, otp, countryCode } = req.body;

    // Normalize: e.g. ++91... -> +91...
    if (phone) phone = phone.replace(/^\++/, '+');
    if (countryCode) countryCode = countryCode.replace(/^\++/, '+');
    // Robust phone parsing (same as sendOtp)
    if (phone && !phoneNumber) {
        phone = phone.replace(/\s+/g, '').replace(/^\++/, '+');
        if (phone.startsWith('+')) {
            phoneNumber = phone.slice(-10);
            countryCode = phone.replace(phoneNumber, '');
        } else {
            phoneNumber = phone;
            countryCode = '';
        }
    }

    if (!phoneNumber || !otp)
        return res.status(400).json({ success: false, message: 'Phone and OTP are required.' });

    // ── Max retry protection ──
    const rateKey = `${countryCode}${phoneNumber}`;
    const attempts = verifyAttemptMap.get(rateKey) || 0;
    if (attempts >= OTP_VERIFY_MAX) {
        return res.status(429).json({
            success: false,
            message: 'Too many wrong attempts. Request a new OTP.'
        });
    }

    try {
        // 1. Try checking users table first (Login flow)
        const [users] = await db.query(
            'SELECT * FROM users WHERE phone = ? AND otp_code = ? AND otp_expiry >= NOW()',
            [phoneNumber, otp]
        );

        if (users.length > 0) {
            const user = users[0];
            // ✅ Clear OTP immediately after success
            await db.query(
                'UPDATE users SET otp_code = NULL, otp_expiry = NULL WHERE id = ?',
                [user.id]
            );

            // Clear rate/verify tracking
            verifyAttemptMap.delete(rateKey);

            const { password: _, otp_code, otp_expiry, ...safeUser } = user;

            return res.status(200).json({
                success: true,
                message: 'OTP verified successfully.',
                token: generateToken(user.id),
                data: safeUser
            });
        }

        // 2. Try checking pending_otps table (Registration flow)
        const [pendings] = await db.query(
            'SELECT * FROM pending_otps WHERE phone = ? AND otp_code = ? AND expiry >= NOW()',
            [phoneNumber, otp]
        );

        if (pendings.length > 0) {
            // ✅ Clear pending OTP
            await db.query('DELETE FROM pending_otps WHERE phone = ?', [phoneNumber]);
            
            // Clear rate/verify tracking
            verifyAttemptMap.delete(rateKey);

            return res.status(200).json({
                success: true,
                message: 'Phone verified successfully. You can now complete registration.',
                isRegistration: true
            });
        }

        // If both fail:
        // Increment failed attempts
        verifyAttemptMap.set(rateKey, attempts + 1);
        return res.status(400).json({
            success: false,
            message: 'Invalid or expired OTP.',
            attemptsLeft: OTP_VERIFY_MAX - (attempts + 1)
        });
    } catch (err) {
        console.error('Verify OTP Error:', err.message);
        res.status(500).json({ success: false, message: 'OTP verification failed. Please try again.' });
    }
};

// ============================================================
// @route   POST /api/update-photo   (legacy — sync photo URL)
// ============================================================
exports.updatePhoto = async (req, res) => {
    const { phone, photoUrl, userId } = req.body;
    try {
        if (userId) {
            await db.query('UPDATE users SET photo_url = ? WHERE id = ?', [photoUrl, userId]);
        } else if (phone) {
            const phoneNumber = phone.replace(/^\+\d+\s?/, '').slice(-10);
            await db.query('UPDATE users SET photo_url = ? WHERE phone = ?', [photoUrl, phoneNumber]);
        } else {
            return res.status(400).json({ success: false, message: 'phone or userId required.' });
        }
        res.status(200).json({ success: true, message: 'Profile photo updated.' });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

// ============================================================
// @route   POST /api/upload-profile   (JWT protected)
// @desc    Upload profile image → save to /uploads → save URL in SQL
// ============================================================
exports.uploadProfileImage = async (req, res) => {
    try {
        console.log('📬 Upload request received from user:', req.user?.id);
        
        // req.user.id is set by the verifyToken middleware
        const userId = req.user?.id;
        if (!userId) {
            console.log('❌ Upload failed: Unauthorized');
            return res.status(401).json({ success: false, message: 'Unauthorized.' });
        }

        // multer puts the uploaded file info in req.file
        if (!req.file) {
            console.log('❌ Upload failed: No file in request');
            return res.status(400).json({ success: false, message: 'No image file provided.' });
        }

        console.log('📁 File received:', req.file.filename, 'Type:', req.file.mimetype);

        // Build the public URL
        const protocol = req.protocol; 
        const host     = req.get('host'); 
        const imageUrl = `${protocol}://${host}/image/${req.file.filename}`;
        
        console.log('🔗 Generated URL:', imageUrl);

        // Save URL to users.photo_url column
        await db.query(
            'UPDATE users SET photo_url = ? WHERE id = ?',
            [imageUrl, userId]
        );

        console.log(`✅ Database updated for user ${userId}`);

        res.status(200).json({
            success: true,
            message: 'Profile image uploaded successfully.',
            imageUrl,
        });
    } catch (err) {
        console.error('💥 Upload Profile Error:', err.message);
        res.status(500).json({ success: false, message: 'Upload failed: ' + err.message });
    }
};


// ============================================================
// @route   PUT /api/update-profile   (JWT protected)
// @desc    Update username, email, name, address, password in SQL
// ============================================================
exports.updateProfile = async (req, res) => {
    const userId = req.user ? req.user.id : null;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized.' });

    const { username, email, farmer_name, owner_name, shop_name, address, current_password, new_password } = req.body;

    try {
        const [rows] = await db.query('SELECT * FROM users WHERE id = ?', [userId]);
        if (rows.length === 0) return res.status(404).json({ success: false, message: 'User not found.' });
        const currentUser = rows[0];

        // Check username uniqueness
        if (username && username !== currentUser.username) {
            const [dup] = await db.query('SELECT id FROM users WHERE username = ? AND id != ?', [username, userId]);
            if (dup.length > 0) return res.status(400).json({ success: false, message: 'Username already taken.' });
        }
        // Check email uniqueness
        if (email && email !== currentUser.email) {
            const [dup] = await db.query('SELECT id FROM users WHERE email = ? AND id != ?', [email, userId]);
            if (dup.length > 0) return res.status(400).json({ success: false, message: 'Email already in use.' });
        }

        // Password change
        let hashedNewPassword = null;
        if (new_password) {
            if (!current_password)
                return res.status(400).json({ success: false, message: 'Current password is required to change password.' });
            const isMatch = await bcrypt.compare(current_password, currentUser.password);
            if (!isMatch)
                return res.status(401).json({ success: false, message: 'Current password is incorrect.' });
            if (new_password.length < 6)
                return res.status(400).json({ success: false, message: 'New password must be at least 6 characters.' });
            const salt = await bcrypt.genSalt(10);
            hashedNewPassword = await bcrypt.hash(new_password, salt);
        }

        // Build dynamic UPDATE query
        const fields = [];
        const values = [];
        if (username)          { fields.push('username = ?');    values.push(username); }
        if (email)             { fields.push('email = ?');        values.push(email); }
        if (farmer_name)       { fields.push('farmer_name = ?'); values.push(farmer_name); }
        if (owner_name)        { fields.push('owner_name = ?');  values.push(owner_name); }
        if (shop_name)         { fields.push('shop_name = ?');   values.push(shop_name); }
        if (address)           { fields.push('address = ?');     values.push(address); }
        if (hashedNewPassword) { fields.push('password = ?');    values.push(hashedNewPassword); }

        if (fields.length > 0) {
            values.push(userId);
            await db.query('UPDATE users SET ' + fields.join(', ') + ' WHERE id = ?', values);
        }

        // Return updated user data (no passwords)
        const [updated] = await db.query('SELECT * FROM users WHERE id = ?', [userId]);
        const safeUser = Object.assign({}, updated[0]);
        delete safeUser.password;
        delete safeUser.otp_code;
        delete safeUser.otp_expiry;

        console.log('Profile updated for user ' + userId);
        res.status(200).json({ success: true, message: 'Profile updated successfully.', data: safeUser });
    } catch (err) {
        console.error('Update Profile Error:', err.message);
        res.status(500).json({ success: false, message: 'Failed to update: ' + err.message });
    }
};
