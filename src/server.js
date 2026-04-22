require('dotenv').config();
const express = require('express');
const cors    = require('cors');
const path    = require('path');
const { initDB } = require('./config/db');
const authRoutes  = require('./routes/authRoutes');

const app = express();

// ── Connect MySQL ──
initDB();

// ── Middleware ──
app.use(cors());
app.use(express.json());

// ── Static file serving for uploaded images ──
// Access via: http://<host>:5000/image/<filename>
app.use('/image', express.static(path.join(__dirname, 'image')));

// ── API Routes ──
app.use('/api', authRoutes);

// ── Root health check ──
app.get('/', (req, res) => {
    res.json({ status: 'ok', message: 'AgroSetu API is running 🌱' });
});

// ── Global error handler ──
app.use((err, req, res, next) => {
    console.error('Server Error:', err.message);

    // Multer-specific errors (file size, type, etc.)
    if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ success: false, message: 'File too large. Max size is 5MB.' });
    }
    if (err.message === 'Only image files are allowed!') {
        return res.status(400).json({ success: false, message: 'Only image files are allowed.' });
    }

    res.status(500).json({
        success: false,
        message: process.env.NODE_ENV === 'development' ? err.message : 'Server Error',
    });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT}`);
    console.log(`   Images served at http://localhost:${PORT}/image`);
});
