const fs = require('fs');
const path = require('path');

const code = `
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

        if (fields.length === 0)
            return res.status(400).json({ success: false, message: 'No fields provided to update.' });

        values.push(userId);
        await db.query('UPDATE users SET ' + fields.join(', ') + ' WHERE id = ?', values);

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
`;

const target = path.join(__dirname, 'src/controllers/authController.js');
fs.appendFileSync(target, code, 'utf8');
console.log('Done: updateProfile appended to authController.js');
