const multer = require('multer');
const path = require('path');
const fs = require('fs');

// ── Ensure src/image folder exists ──
const uploadDir = path.join(__dirname, '../image');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

// ── Disk storage: save with unique timestamp filename ──
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        // e.g. profile_1712700000000.jpg
        let ext = path.extname(file.originalname).toLowerCase();
        
        // If extension is missing (common on web blobs), infer from mimetype
        if (!ext) {
            const mimeToExt = {
                'image/jpeg': '.jpg',
                'image/jpg': '.jpg',
                'image/png': '.png',
                'image/gif': '.gif',
                'image/webp': '.webp'
            };
            ext = mimeToExt[file.mimetype] || '.jpg';
        }

        const filename = `profile_${Date.now()}${ext}`;
        cb(null, filename);
    },
});

// ── File filter: Allow various image forms ──
const fileFilter = (req, file, cb) => {
    const allowedMimeTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'];
    if (allowedMimeTypes.includes(file.mimetype)) {
        cb(null, true);
    } else {
        cb(new Error('Only JPG, PNG, GIF, and WEBP images are allowed!'), false);
    }
};

// ── Export configured multer instance ──
// Max size: 5 MB
const upload = multer({
    storage,
    fileFilter,
    limits: { fileSize: 5 * 1024 * 1024 },
});

module.exports = upload;
