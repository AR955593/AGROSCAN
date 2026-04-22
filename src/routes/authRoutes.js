const express = require('express');
const router  = express.Router();
const { check } = require('express-validator');

// Controllers
const {
    register,
    loginEmail,
    loginId,
    sendOtp,
    verifyOtp,
    updatePhoto,
    uploadProfileImage,
    updateProfile,
} = require('../controllers/authController');

// Middleware
const verifyToken = require('../middleware/auth');
const upload      = require('../middleware/upload');

// ── Registration ──
router.post('/register', [
    check('role',     'Role is required (farmer/seller)').isIn(['farmer', 'seller']),
    check('email',    'Please include a valid email').isEmail(),
    check('phoneNumber').custom((value, { req }) => {
        if (!req.body.phone && !req.body.phoneNumber) {
            throw new Error('Phone number is required');
        }
        return true;
    }),
    check('password', 'Password must be at least 6 characters').isLength({ min: 6 }),
], register);

// ── Login ──
router.post('/login/email', loginEmail);
router.post('/login/id',    loginId);

// ── OTP ──
router.post('/login/phone/send-otp',   sendOtp);
router.post('/login/phone/verify-otp', verifyOtp);

// ── Legacy photo sync ──
router.post('/update-photo', updatePhoto);

// ── Profile image upload → Node.js /uploads → SQL ──
router.post('/upload-profile', verifyToken, upload.single('image'), uploadProfileImage);

// ── Update profile fields (username/email/name/password/address) ──
router.put('/update-profile', verifyToken, updateProfile);

module.exports = router;

