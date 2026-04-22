const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const UserSchema = new mongoose.Schema({
    role: {
        type: String,
        enum: ['farmer', 'seller'],
        required: true
    },
    email: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        lowercase: true
    },
    countryCode: {
        type: String,
        required: true,
        trim: true
    },
    phoneNumber: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    password: {
        type: String,
        required: true
    },
    address: {
        type: String,
        trim: true
    },
    // Farmer fields
    farmerId: {
        type: String,
        unique: true,
        sparse: true,
        trim: true
    },
    farmerName: {
        type: String,
        trim: true
    },
    // Seller fields
    sellerId: {
        type: String,
        unique: true,
        sparse: true,
        trim: true
    },
    shopName: {
        type: String,
        trim: true
    },
    ownerName: {
        type: String,
        trim: true
    },
    aadharNumber: {
        type: String,
        trim: true
    },
    licenseNo: {
        type: String,
        trim: true
    },
    // OTP storage for phone login
    otp: {
        code: String,
        expiry: Date
    }
}, {
    timestamps: true,
    collection: 'agrosetu'
});

// Hash password before saving
UserSchema.pre('save', async function (next) {
    if (!this.isModified('password')) return next();

    try {
        const salt = await bcrypt.genSalt(10);
        this.password = await bcrypt.hash(this.password, salt);
        next();
    } catch (err) {
        next(err);
    }
});

// Method to compare password
UserSchema.methods.comparePassword = async function (candidatePassword) {
    return await bcrypt.compare(candidatePassword, this.password);
};

module.exports = mongoose.model('User', UserSchema);
