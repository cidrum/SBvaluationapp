const express = require('express');
const axios = require('axios');
const path = require('path');
const multer = require('multer');
const XLSX = require('xlsx');
const fs = require('fs');
const { google } = require('googleapis');
const puppeteer = require('puppeteer');
const cheerio = require('cheerio');
const session = require('express-session');
const crypto = require('crypto');
const db = require('./database');
const nodemailer = require('nodemailer');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Session middleware
app.use(session({
    secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
    resave: false,
    saveUninitialized: false,
    cookie: {
        secure: process.env.NODE_ENV === 'production',
        maxAge: 24 * 60 * 60 * 1000 // 24 hours
    }
}));

// Serve static files for auth pages (no auth required)
app.use('/auth', express.static(path.join(__dirname, 'public', 'auth')));

// Authentication middleware
function requireAuth(req, res, next) {
    if (req.session && req.session.userId) {
        return next();
    }
    res.status(401).json({ error: 'Unauthorized. Please login.' });
}

// Serve protected static files
app.use(express.static(path.join(__dirname, 'public'), {
    setHeaders: (res, path) => {
        if (!path.endsWith('.html') && !path.endsWith('/')) return;
        // This will be checked by client-side redirect
    }
}));

// Create directories
const uploadsDir = path.join(__dirname, 'uploads');
const outputsDir = path.join(__dirname, 'outputs');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir);
if (!fs.existsSync(outputsDir)) fs.mkdirSync(outputsDir);

// Configure multer
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadsDir),
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + '-' + file.originalname);
    }
});
const upload = multer({
    storage: storage,
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        if (ext === '.csv' || ext === '.xlsx' || ext === '.xls' || ext === '.json') {
            cb(null, true);
        } else {
            cb(new Error('Only CSV, Excel, and JSON files are allowed'));
        }
    }
});

// Configuration
const SERP_API_KEY = process.env.SERP_API_KEY;
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

// Store jobs
const batchJobs = new Map();
const googleSheetsJobs = new Map();

// =======================
// EMAIL SERVICE
// =======================

// Create email transporter
let emailTransporter = null;

function createEmailTransporter() {
    if (!process.env.EMAIL_USER || !process.env.EMAIL_PASSWORD) {
        console.log('⚠️  Email configuration not set. Email notifications will be disabled.');
        return null;
    }

    try {
        const transporter = nodemailer.createTransport({
            service: process.env.EMAIL_SERVICE || 'gmail',
            auth: {
                user: process.env.EMAIL_USER,
                pass: process.env.EMAIL_PASSWORD
            }
        });

        console.log('✅ Email transporter configured');
        return transporter;
    } catch (error) {
        console.error('❌ Failed to create email transporter:', error.message);
        return null;
    }
}

emailTransporter = createEmailTransporter();

// Send completion email
async function sendCompletionEmail(userEmail, jobDetails) {
    if (!emailTransporter) {
        console.log('⚠️  Email not configured, skipping notification');
        return;
    }

    const { jobId, totalRows, processedRows, spreadsheetName, status, error } = jobDetails;

    const subject = status === 'completed'
        ? '✅ Valuation Processing Complete'
        : '❌ Valuation Processing Failed';

    const html = status === 'completed'
        ? `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <h2 style="color: #22c55e;">✅ Valuation Processing Complete!</h2>
                <p>Your Google Sheets valuation job has been completed successfully.</p>

                <div style="background: #f5f5f5; padding: 20px; border-radius: 8px; margin: 20px 0;">
                    <h3 style="margin-top: 0;">Job Details:</h3>
                    <p><strong>Spreadsheet:</strong> ${spreadsheetName || 'N/A'}</p>
                    <p><strong>Job ID:</strong> ${jobId}</p>
                    <p><strong>Rows Processed:</strong> ${processedRows} / ${totalRows}</p>
                    <p><strong>Status:</strong> Completed</p>
                </div>

                <p>You can now view your updated spreadsheet with the valuation data.</p>

                <p style="color: #666; font-size: 14px; margin-top: 30px;">
                    This is an automated notification from the Surgical Inventory Valuation App.
                </p>
            </div>
        `
        : `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <h2 style="color: #ef4444;">❌ Valuation Processing Failed</h2>
                <p>Unfortunately, your Google Sheets valuation job encountered an error.</p>

                <div style="background: #f5f5f5; padding: 20px; border-radius: 8px; margin: 20px 0;">
                    <h3 style="margin-top: 0;">Job Details:</h3>
                    <p><strong>Spreadsheet:</strong> ${spreadsheetName || 'N/A'}</p>
                    <p><strong>Job ID:</strong> ${jobId}</p>
                    <p><strong>Rows Processed:</strong> ${processedRows} / ${totalRows}</p>
                    <p><strong>Status:</strong> Failed</p>
                    ${error ? `<p><strong>Error:</strong> ${error}</p>` : ''}
                </div>

                <p>Please try running the job again or contact support if the issue persists.</p>

                <p style="color: #666; font-size: 14px; margin-top: 30px;">
                    This is an automated notification from the Surgical Inventory Valuation App.
                </p>
            </div>
        `;

    try {
        await emailTransporter.sendMail({
            from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
            to: userEmail,
            subject: subject,
            html: html
        });

        console.log(`📧 Email notification sent to: ${userEmail}`);
    } catch (error) {
        console.error('❌ Failed to send email:', error.message);
    }
}

// =======================
// SCHEDULING UTILITIES
// =======================

// Calculate next run time based on schedule time (HH:MM format)
function calculateNextRun(scheduleTime) {
    const [hours, minutes] = scheduleTime.split(':').map(Number);
    const now = new Date();
    const nextRun = new Date();

    nextRun.setHours(hours, minutes, 0, 0);

    // If the scheduled time has already passed today, schedule for tomorrow
    if (nextRun <= now) {
        nextRun.setDate(nextRun.getDate() + 1);
    }

    return nextRun.toISOString();
}

// Check and run scheduled jobs every minute
setInterval(async () => {
    try {
        const dueJobs = db.getActiveScheduledJobs.all();

        for (const job of dueJobs) {
            console.log(`\n⏰ Running scheduled job: ${job.id} at ${new Date().toISOString()}`);

            // Parse the column mapping and selected sheets
            const columnMapping = JSON.parse(job.column_mapping);
            const selectedSheets = job.selected_sheets ? JSON.parse(job.selected_sheets) : null;
            const credentials = JSON.parse(job.service_account_credentials);

            // Create a job ID
            const jobId = `scheduled-${job.id}-${Date.now()}`;

            // Get spreadsheet name for email notification
            let spreadsheetName = 'Unknown Spreadsheet';
            try {
                const auth = new google.auth.GoogleAuth({
                    credentials: credentials,
                    scopes: ['https://www.googleapis.com/auth/spreadsheets']
                });
                const sheets = google.sheets({ version: 'v4', auth });
                const spreadsheet = await sheets.spreadsheets.get({
                    spreadsheetId: job.spreadsheet_id
                });
                spreadsheetName = spreadsheet.data.properties.title;
            } catch (err) {
                console.log('   ⚠️  Could not fetch spreadsheet name for email');
            }

            // Add job to tracking with email notification settings
            googleSheetsJobs.set(jobId, {
                status: 'processing',
                progress: 0,
                total: 0,
                current: 0,
                startTime: new Date(),
                scheduledJobId: job.id,
                spreadsheetId: job.spreadsheet_id,
                spreadsheetName: spreadsheetName,
                runInBackground: job.run_in_background === 1,
                notificationEmail: job.notification_email || null
            });

            console.log(`   Sheets to process: ${selectedSheets ? selectedSheets.join(', ') : 'all'}`);
            if (job.run_in_background === 1 && job.notification_email) {
                console.log(`   📧 Email notifications enabled: ${job.notification_email}`);
            }

            // Start processing asynchronously (don't await)
            processGoogleSheets(
                job.spreadsheet_id,
                credentials,
                jobId,
                columnMapping,
                job.process_all_sheets === 1,
                selectedSheets || []
            ).catch(error => {
                console.error(`❌ Scheduled job ${job.id} failed:`, error);
            });

            // Update last run and calculate next run
            const nextRun = calculateNextRun(job.schedule_time);
            db.updateScheduledJobLastRun.run(nextRun, job.id);

            console.log(`   Next run scheduled for: ${nextRun}`);
        }
    } catch (error) {
        console.error('Error checking scheduled jobs:', error);
    }
}, 60000); // Check every minute

// =======================
// AUTHENTICATION ROUTES
// =======================

// Check auth status
app.get('/api/auth/check', (req, res) => {
    if (req.session && req.session.userId) {
        const user = db.getUserById.get(req.session.userId);
        return res.json({ authenticated: true, username: user.username });
    }
    res.json({ authenticated: false });
});

// Login
app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body;

    if (!username || !password) {
        return res.status(400).json({ error: 'Username and password are required' });
    }

    const user = db.getUserByUsername.get(username);
    if (!user) {
        return res.status(401).json({ error: 'Invalid username or password' });
    }

    const passwordHash = db.hashPassword(password);
    if (passwordHash !== user.password_hash) {
        return res.status(401).json({ error: 'Invalid username or password' });
    }

    // Set session
    req.session.userId = user.id;
    req.session.username = user.username;

    // Update last login
    db.updateLastLogin.run(user.id);

    console.log(`✅ User logged in: ${username}`);
    res.json({ success: true, username: user.username });
});

// Register
app.post('/api/auth/register', (req, res) => {
    const { username, password, email } = req.body;

    if (!username || !password) {
        return res.status(400).json({ error: 'Username and password are required' });
    }

    if (username.length < 3) {
        return res.status(400).json({ error: 'Username must be at least 3 characters long' });
    }

    if (password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters long' });
    }

    // Check if username exists
    const existingUser = db.getUserByUsername.get(username);
    if (existingUser) {
        return res.status(409).json({ error: 'Username already exists' });
    }

    try {
        const passwordHash = db.hashPassword(password);
        const newUser = db.createAppUser.run(username, passwordHash, email || null);

        console.log(`✅ New user registered: ${username}`);
        res.json({ success: true, message: 'Account created successfully' });
    } catch (error) {
        console.error('Registration error:', error);
        res.status(500).json({ error: 'Failed to create account' });
    }
});

// Forgot password - Request reset token
app.post('/api/auth/forgot-password', (req, res) => {
    const { identifier } = req.body; // username or email

    if (!identifier) {
        return res.status(400).json({ error: 'Username or email is required' });
    }

    const user = db.getUserByUsername.get(identifier);
    if (!user) {
        // Don't reveal if user exists
        return res.json({ success: true, message: 'If an account exists, a reset token has been generated.' });
    }

    // Generate reset token
    const resetToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = Date.now() + (60 * 60 * 1000); // 1 hour

    db.setResetToken.run(resetToken, expiresAt, identifier, identifier);

    console.log(`🔑 Password reset token generated for: ${identifier}`);
    console.log(`   Token: ${resetToken}`);
    console.log(`   Expires: ${new Date(expiresAt).toLocaleString()}`);

    res.json({
        success: true,
        message: 'Reset token generated. (In production, this would be emailed)',
        resetToken: resetToken // In production, this would be emailed instead
    });
});

// Reset password with token
app.post('/api/auth/reset-password', (req, res) => {
    const { token, newPassword } = req.body;

    if (!token || !newPassword) {
        return res.status(400).json({ error: 'Token and new password are required' });
    }

    if (newPassword.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters long' });
    }

    const user = db.getUserByResetToken.get(token, Date.now());
    if (!user) {
        return res.status(400).json({ error: 'Invalid or expired reset token' });
    }

    const newPasswordHash = db.hashPassword(newPassword);
    db.updatePassword.run(newPasswordHash, user.id);

    console.log(`✅ Password reset for user: ${user.username}`);
    res.json({ success: true, message: 'Password reset successfully' });
});

// Logout
app.post('/api/auth/logout', (req, res) => {
    if (req.session) {
        req.session.destroy();
    }
    res.json({ success: true });
});

// =======================
// PROTECTED ROUTES
// =======================

// Main app route (protected)
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use('/outputs', express.static(outputsDir));

// =======================
// GOOGLE SHEETS CONFIGURATION
// =======================

// Get all Google Sheets configurations
app.get('/api/sheets-configs', requireAuth, (req, res) => {
    try {
        const configs = db.getAllGoogleSheetsConfigs.all(req.session.userId);
        res.json({ success: true, configs });
    } catch (error) {
        console.error('Error retrieving Google Sheets configs:', error);
        res.status(500).json({ error: 'Failed to retrieve configurations' });
    }
});

// Get a specific Google Sheets configuration
app.get('/api/sheets-config/:id', requireAuth, (req, res) => {
    try {
        const config = db.getGoogleSheetsConfigById.get(req.params.id, req.session.userId);
        if (config) {
            res.json({ success: true, config });
        } else {
            res.status(404).json({ error: 'Configuration not found' });
        }
    } catch (error) {
        console.error('Error retrieving Google Sheets config:', error);
        res.status(500).json({ error: 'Failed to retrieve configuration' });
    }
});

// Save Google Sheets configuration
app.post('/api/sheets-config', requireAuth, (req, res) => {
    try {
        const { connectionName, spreadsheetId, credentials } = req.body;

        if (!connectionName || !spreadsheetId || !credentials) {
            return res.status(400).json({ error: 'Connection name, spreadsheet ID, and credentials are required' });
        }

        // Validate JSON credentials
        try {
            JSON.parse(credentials);
        } catch (e) {
            return res.status(400).json({ error: 'Invalid JSON format for credentials' });
        }

        const config = db.saveGoogleSheetsConfig.get(req.session.userId, connectionName, spreadsheetId, credentials);
        console.log(`✅ Google Sheets config saved for user: ${req.session.username}, connection: ${connectionName}`);

        res.json({ success: true, message: 'Configuration saved successfully', config });
    } catch (error) {
        console.error('Error saving Google Sheets config:', error);
        res.status(500).json({ error: 'Failed to save configuration' });
    }
});

// Delete Google Sheets configuration
app.delete('/api/sheets-config/:id', requireAuth, (req, res) => {
    try {
        db.deleteGoogleSheetsConfig.run(req.params.id, req.session.userId);
        console.log(`🗑️  Google Sheets config deleted for user: ${req.session.username}`);
        res.json({ success: true, message: 'Configuration deleted successfully' });
    } catch (error) {
        console.error('Error deleting Google Sheets config:', error);
        res.status(500).json({ error: 'Failed to delete configuration' });
    }
});

// =======================
// SCHEDULED JOBS
// =======================

// Get all scheduled jobs
app.get('/api/scheduled-jobs', requireAuth, (req, res) => {
    try {
        const jobs = db.getAllScheduledJobs.all(req.session.userId);
        res.json({ success: true, jobs });
    } catch (error) {
        console.error('Error retrieving scheduled jobs:', error);
        res.status(500).json({ error: 'Failed to retrieve scheduled jobs' });
    }
});

// Get a specific scheduled job
app.get('/api/scheduled-job/:id', requireAuth, (req, res) => {
    try {
        const job = db.getScheduledJobById.get(req.params.id, req.session.userId);
        if (job) {
            res.json({ success: true, job });
        } else {
            res.status(404).json({ error: 'Scheduled job not found' });
        }
    } catch (error) {
        console.error('Error retrieving scheduled job:', error);
        res.status(500).json({ error: 'Failed to retrieve scheduled job' });
    }
});

// Create a scheduled job
app.post('/api/scheduled-job', requireAuth, (req, res) => {
    try {
        const { sheet_config_id, scheduled_time, column_mapping, process_all_sheets, selected_sheets, run_in_background, notification_email } = req.body;

        if (!sheet_config_id || !scheduled_time || !column_mapping) {
            return res.status(400).json({ error: 'Sheet config ID, schedule time, and column mapping are required' });
        }

        // Validate sheet config exists and belongs to user
        const config = db.getGoogleSheetsConfigById.get(sheet_config_id, req.session.userId);
        if (!config) {
            return res.status(404).json({ error: 'Sheet configuration not found' });
        }

        // Calculate next run time
        const nextRun = calculateNextRun(scheduled_time);

        const job = db.createScheduledJob.get(
            req.session.userId,
            sheet_config_id,
            scheduled_time,
            JSON.stringify(column_mapping),
            process_all_sheets ? 1 : 0,
            selected_sheets ? JSON.stringify(selected_sheets) : null,
            run_in_background ? 1 : 0,
            notification_email || null,
            nextRun
        );

        console.log(`✅ Scheduled job created for user: ${req.session.username}, time: ${scheduled_time}`);
        if (run_in_background && notification_email) {
            console.log(`   📧 Email notifications enabled: ${notification_email}`);
        }
        res.json({ success: true, message: 'Scheduled job created successfully', job });
    } catch (error) {
        console.error('Error creating scheduled job:', error);
        res.status(500).json({ error: 'Failed to create scheduled job' });
    }
});

// Update a scheduled job
app.put('/api/scheduled-job/:id', requireAuth, (req, res) => {
    try {
        const { scheduled_time, column_mapping, process_all_sheets, selected_sheets, is_active, run_in_background, notification_email } = req.body;

        if (!scheduled_time || !column_mapping) {
            return res.status(400).json({ error: 'Schedule time and column mapping are required' });
        }

        // Calculate next run time
        const nextRun = calculateNextRun(scheduled_time);

        db.updateScheduledJob.run(
            scheduled_time,
            JSON.stringify(column_mapping),
            process_all_sheets ? 1 : 0,
            selected_sheets ? JSON.stringify(selected_sheets) : null,
            is_active ? 1 : 0,
            run_in_background ? 1 : 0,
            notification_email || null,
            nextRun,
            req.params.id,
            req.session.userId
        );

        console.log(`✅ Scheduled job updated for user: ${req.session.username}`);
        if (run_in_background && notification_email) {
            console.log(`   📧 Email notifications enabled: ${notification_email}`);
        }
        res.json({ success: true, message: 'Scheduled job updated successfully' });
    } catch (error) {
        console.error('Error updating scheduled job:', error);
        res.status(500).json({ error: 'Failed to update scheduled job' });
    }
});

// Delete a scheduled job
app.delete('/api/scheduled-job/:id', requireAuth, (req, res) => {
    try {
        db.deleteScheduledJob.run(req.params.id, req.session.userId);
        console.log(`🗑️  Scheduled job deleted for user: ${req.session.username}`);
        res.json({ success: true, message: 'Scheduled job deleted successfully' });
    } catch (error) {
        console.error('Error deleting scheduled job:', error);
        res.status(500).json({ error: 'Failed to delete scheduled job' });
    }
});

// =======================
// SINGLE VALUATION
// =======================
app.post('/valuation', requireAuth, async (req, res) => {
    try {
        const { product_name, description, manufacturer } = req.body;
        if (!product_name || product_name.trim() === '') {
            return res.status(400).json({ error: 'Product name is required' });
        }
        const result = await performSingleValuation(product_name, description, manufacturer);
        return res.json(result);
    } catch (error) {
        console.error('Unexpected Error:', error);
        return res.status(500).json({ error: `An unexpected error occurred: ${error.message}` });
    }
});

// =======================
// BATCH FILE UPLOAD - Get Headers
// =======================
app.post('/batch-get-headers', upload.single('file'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No file uploaded' });
        }

        const workbook = XLSX.readFile(req.file.path);
        const sheetNames = workbook.SheetNames;
        const firstSheet = workbook.Sheets[sheetNames[0]];
        const data = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });
        const headers = data[0] || [];

        // Store file info temporarily
        const fileId = Date.now().toString();
        batchJobs.set(fileId, {
            filePath: req.file.path,
            fileName: req.file.originalname,
            sheetNames: sheetNames,
            headers: headers
        });

        return res.json({
            success: true,
            fileId: fileId,
            headers: headers,
            sheetNames: sheetNames
        });
    } catch (error) {
        console.error('Header extraction error:', error);
        return res.status(500).json({ error: `Failed to read file: ${error.message}` });
    }
});

// =======================
// BATCH FILE UPLOAD - Start Processing
// =======================
app.post('/batch-start-processing', async (req, res) => {
    try {
        const { fileId, columnMapping, processAllSheets } = req.body;

        const fileInfo = batchJobs.get(fileId);
        if (!fileInfo) {
            return res.status(404).json({ error: 'File not found. Please re-upload.' });
        }

        const jobId = Date.now().toString();
        batchJobs.set(jobId, {
            status: 'processing',
            progress: 0,
            total: 0,
            current: 0,
            startTime: new Date(),
            fileName: fileInfo.fileName
        });

        // Process file asynchronously with column mapping
        processBatchFileWithMapping(fileInfo.filePath, jobId, columnMapping, processAllSheets === true);

        // Clean up temp file info
        batchJobs.delete(fileId);

        return res.json({
            success: true,
            jobId: jobId,
            message: 'Processing started'
        });
    } catch (error) {
        console.error('Processing start error:', error);
        return res.status(500).json({ error: `Failed to start processing: ${error.message}` });
    }
});

// =======================
// BATCH STATUS
// =======================
app.get('/batch-status/:jobId', (req, res) => {
    const job = batchJobs.get(req.params.jobId);
    if (!job) {
        return res.status(404).json({ error: 'Job not found' });
    }
    return res.json(job);
});

// =======================
// BATCH DOWNLOAD
// =======================
app.get('/batch-download/:jobId', (req, res) => {
    const job = batchJobs.get(req.params.jobId);
    if (!job) {
        return res.status(404).json({ error: 'Job not found' });
    }
    if (job.status !== 'completed') {
        return res.status(400).json({ error: 'Job not completed yet' });
    }
    if (!job.outputFile || !fs.existsSync(job.outputFile)) {
        return res.status(404).json({ error: 'Output file not found' });
    }
    res.download(job.outputFile);
});

// =======================
// GOOGLE SHEETS - Connect & Get Headers (Service Account)
// =======================
app.post('/sheets-connect', requireAuth, async (req, res) => {
    try {
        const { connectionName, spreadsheetId, credentials } = req.body;

        if (!spreadsheetId) {
            return res.status(400).json({ error: 'Spreadsheet ID is required' });
        }

        if (!credentials) {
            return res.status(400).json({ error: 'Service Account credentials are required' });
        }

        // Parse credentials
        let credentialsObj;
        try {
            credentialsObj = typeof credentials === 'string' ? JSON.parse(credentials) : credentials;
        } catch (e) {
            return res.status(400).json({ error: 'Invalid credentials format. Must be valid JSON.' });
        }

        // Create auth client from service account credentials
        const auth = new google.auth.GoogleAuth({
            credentials: credentialsObj,
            scopes: ['https://www.googleapis.com/auth/spreadsheets']
        });

        const sheets = google.sheets({ version: 'v4', auth });

        // Get spreadsheet info
        const spreadsheet = await sheets.spreadsheets.get({
            spreadsheetId: spreadsheetId
        });

        const sheetNames = spreadsheet.data.sheets.map(s => s.properties.title);

        // Get headers from all sheets
        const allHeaders = {};
        for (const sheetName of sheetNames) {
            const response = await sheets.spreadsheets.values.get({
                spreadsheetId: spreadsheetId,
                range: `${sheetName}!1:1`
            });
            allHeaders[sheetName] = response.data.values ? response.data.values[0] : [];
        }

        // Use first sheet's headers as default for initial display
        const headers = allHeaders[sheetNames[0]] || [];

        // Save configuration to database for this user (only if connectionName is provided AND it's a new connection)
        // This MUST happen BEFORE storing in Map so we can use the database ID
        let savedConfigId = null;
        if (req.session && req.session.userId && connectionName) {
            try {
                // Check if this connection already exists in the database
                const existingConfigs = db.getAllGoogleSheetsConfigs.all(req.session.userId);
                const existingConfig = existingConfigs.find(c => c.spreadsheet_id === spreadsheetId);

                if (existingConfig) {
                    savedConfigId = existingConfig.id;
                    console.log(`✅ Using existing Google Sheets config (ID: ${savedConfigId}) for user: ${req.session.username}`);
                } else {
                    // Only save if it doesn't exist
                    const credentialsStr = typeof credentials === 'string' ? credentials : JSON.stringify(credentials);
                    const config = db.saveGoogleSheetsConfig.get(req.session.userId, connectionName, spreadsheetId, credentialsStr);
                    savedConfigId = config.id;
                    console.log(`💾 Saved new Google Sheets config (ID: ${savedConfigId}) for user: ${req.session.username}, connection: ${connectionName}`);
                }
            } catch (saveError) {
                console.error('Warning: Failed to save config:', saveError.message);
                // Don't fail the connection if save fails
            }
        }

        // Store connection info with credentials for later use
        // Use savedConfigId if available, otherwise use timestamp
        const connectionId = savedConfigId ? savedConfigId.toString() : Date.now().toString();
        googleSheetsJobs.set(connectionId, {
            spreadsheetId,
            credentials: credentialsObj,
            sheetNames,
            headers,
            allHeaders  // Store all sheet headers
        });

        console.log(`✅ Connected to Google Sheets: ${spreadsheet.data.properties.title}`);
        console.log(`   Sheets found: ${sheetNames.join(', ')}`);
        console.log(`   First sheet headers:`, headers);

        // Check if there's an active job running for this spreadsheet
        let activeJobId = null;
        for (const [jobId, job] of googleSheetsJobs.entries()) {
            if (job.spreadsheetId === spreadsheetId && (job.status === 'processing' || job.status === 'pending')) {
                activeJobId = jobId;
                console.log(`🔄 Found active job for this spreadsheet: ${jobId}`);
                break;
            }
        }

        return res.json({
            success: true,
            connectionId: savedConfigId || connectionId,
            sheetNames,
            headers,
            allHeaders,  // Send all headers to frontend
            spreadsheetName: spreadsheet.data.properties.title,
            activeJobId: activeJobId  // Return active job ID if one exists
        });

    } catch (error) {
        console.error('Google Sheets connection error:', error);
        return res.status(500).json({
            error: `Failed to connect to Google Sheets: ${error.message}`
        });
    }
});

// =======================
// GOOGLE SHEETS - Start Processing
// =======================
app.post('/sheets-start-processing', requireAuth, async (req, res) => {
    try {
        const { connectionId, columnMapping, processAllSheets, selectedSheets, runInBackground, notificationEmail } = req.body;

        console.log(`\n🚀 START PROCESSING REQUEST RECEIVED`);
        console.log(`   Connection ID: ${connectionId}`);
        console.log(`   Selected Sheets: ${selectedSheets?.join(', ')}`);
        console.log(`   Process All Sheets: ${processAllSheets}`);
        console.log(`   Run in Background: ${runInBackground ? 'YES' : 'NO'}`);
        console.log(`   Notification Email: ${notificationEmail || 'Not provided'}`);

        // First try to get from googleSheetsJobs Map
        let connectionInfo = googleSheetsJobs.get(connectionId);
        console.log(`   Found in Map: ${connectionInfo ? 'YES' : 'NO'}`);

        // If not found in Map, try to get from database
        if (!connectionInfo) {
            console.log(`   Connection ${connectionId} not found in Map, checking database...`);
            const config = db.getGoogleSheetsConfigById.get(connectionId, req.session.userId);
            if (!config) {
                console.log(`   ❌ Connection ${connectionId} NOT FOUND in database either!`);
                return res.status(404).json({ error: 'Connection not found. Please reconnect.' });
            }

            // Parse credentials and recreate connection info
            const credentialsObj = JSON.parse(config.service_account_credentials);

            // Get sheet info from Google Sheets API
            const auth = new google.auth.GoogleAuth({
                credentials: credentialsObj,
                scopes: ['https://www.googleapis.com/auth/spreadsheets']
            });
            const sheets = google.sheets({ version: 'v4', auth });
            const spreadsheet = await sheets.spreadsheets.get({
                spreadsheetId: config.spreadsheet_id
            });
            const sheetNames = spreadsheet.data.sheets.map(s => s.properties.title);

            connectionInfo = {
                spreadsheetId: config.spreadsheet_id,
                credentials: credentialsObj,
                sheetNames: sheetNames
            };
            console.log(`✅ Recreated connection info from database`);
        }

        const jobId = Date.now().toString();

        // Get spreadsheet name for email notification
        let spreadsheetName = 'Unknown Spreadsheet';
        try {
            const auth = new google.auth.GoogleAuth({
                credentials: connectionInfo.credentials,
                scopes: ['https://www.googleapis.com/auth/spreadsheets']
            });
            const sheets = google.sheets({ version: 'v4', auth });
            const spreadsheet = await sheets.spreadsheets.get({
                spreadsheetId: connectionInfo.spreadsheetId
            });
            spreadsheetName = spreadsheet.data.properties.title;
        } catch (err) {
            console.log('   ⚠️  Could not fetch spreadsheet name for email');
        }

        googleSheetsJobs.set(jobId, {
            status: 'processing',
            progress: 0,
            total: 0,
            current: 0,
            startTime: new Date(),
            spreadsheetId: connectionInfo.spreadsheetId,
            spreadsheetName: spreadsheetName,
            runInBackground: runInBackground || false,
            notificationEmail: notificationEmail || null,
            userId: req.session.userId
        });

        // Process Google Sheets asynchronously
        processGoogleSheets(
            connectionInfo.spreadsheetId,
            connectionInfo.credentials,
            jobId,
            columnMapping,
            processAllSheets,
            selectedSheets || [connectionInfo.sheetNames[0]]
        );

        // DON'T delete the connection info - keep it so user can start processing again
        // The connection info is needed for future processing requests

        const message = runInBackground
            ? 'Processing started in background. You will receive an email when complete.'
            : 'Processing started';

        return res.json({
            success: true,
            jobId: jobId,
            message: message,
            runInBackground: runInBackground || false
        });

    } catch (error) {
        console.error('Sheets processing start error:', error);
        return res.status(500).json({ error: `Failed to start processing: ${error.message}` });
    }
});

// =======================
// GOOGLE SHEETS - Status
// =======================
app.get('/sheets-status/:jobId', requireAuth, (req, res) => {
    const job = googleSheetsJobs.get(req.params.jobId);
    if (!job) {
        return res.status(404).json({ error: 'Job not found' });
    }
    return res.json(job);
});

// =======================
// GOOGLE SHEETS - Stop Processing
// =======================
app.post('/sheets-stop/:jobId', requireAuth, (req, res) => {
    const job = googleSheetsJobs.get(req.params.jobId);
    if (!job) {
        return res.status(404).json({ error: 'Job not found' });
    }
    job.stopRequested = true;
    job.status = 'stopped';
    console.log(`🛑 Stop requested for job ${req.params.jobId}`);
    return res.json({ success: true, message: 'Stop request sent' });
});

// =======================
// VALUATION FUNCTION
// =======================
async function performSingleValuation(product_name, description, manufacturer, expDate) {
    // Validate input
    if (!product_name || typeof product_name !== 'string' || product_name.trim() === '') {
        console.log('      ⚠️  Skipping: Empty or invalid product name');
        return {
            success: false,
            error: 'empty product name',
            product_name: product_name || 'N/A',
            pricing_data: null,
            analysis: 'empty product name'
        };
    }

    const refValue = product_name.trim();

    // First, check the database for a quick lookup
    try {
        const dbLookup = db.getValuationByItem.get(refValue);
        if (dbLookup && dbLookup.avg_cost > 0) {
            console.log(`      💾 Found in database: $${dbLookup.avg_cost.toFixed(2)}`);
            return {
                success: true,
                product_name: product_name,
                pricing_data: {
                    average: dbLookup.avg_cost,
                    min: dbLookup.avg_cost,
                    max: dbLookup.avg_cost,
                    total_listings: 1,
                    individual_prices: [dbLookup.avg_cost]
                },
                analysis: `Price found in database: $${dbLookup.avg_cost.toFixed(2)}`
            };
        }
    } catch (dbError) {
        console.log('      ⚠️  Database lookup error:', dbError.message);
    }

    // Build search query with description for better results
    let searchQuery = refValue;
    if (description && description.trim() !== '') {
        searchQuery += ` ${description.trim()}`;
    }

    try {
        console.log('Valuing product:', refValue);
        if (description) console.log('   Description:', description.substring(0, 50) + '...');

        const browser = await puppeteer.launch({
            headless: true,
            args: ['--disable-gpu', '--disable-setuid-sandbox', '--no-sandbox']
        });

        const page = await browser.newPage();

        // Try synergysurgical.com first with ref number
        let url = `https://www.synergysurgical.com/search/in-date,expired,short-dated/search/${encodeURIComponent(refValue)}`;
        await page.goto(url, { waitUntil: 'networkidle0', timeout: 25000 });

        let content = await page.content();
        let $ = cheerio.load(content);
        let isMatch = false;
        let finalPricePerUnit = "";

        console.log(refValue, ":", $('.adv_result').length, "results found on synergysurgical.com");

        // If no results with ref number, try with description
        if ($('.adv_result').length === 0 && description && description.trim() !== '') {
            console.log('   Trying with description...');
            url = `https://www.synergysurgical.com/search/in-date,expired,short-dated/search/${encodeURIComponent(description.trim())}`;
            await page.goto(url, { waitUntil: 'networkidle0', timeout: 25000 });
            content = await page.content();
            $ = cheerio.load(content);
            console.log(description, ":", $('.adv_result').length, "results found");
        }

        $('.adv_result').each((index, element) => {
            const ref = $(element).find('.itn').text().trim();
            let priceText = $(element).find('.prc').text().trim();

            const refValue2 = refValue.split(' ');
            const refValue3 = ref.split('-');

            if (refValue != "" && (refValue.includes(ref) || refValue.includes(ref.replace(/-/g, '')) ||
                (refValue3.length > 0 && (refValue.includes(refValue3[0]) || refValue.includes(refValue3[0].replace(/-/g, '')))) ||
                (refValue2.length == 1 && (ref.includes(refValue2[0]) || ref.includes(refValue2[0].replace(/-/g, '')))) ||
                (refValue2.length >= 2 && (ref.includes(refValue2[0]) || ref.includes(refValue2[0].replace(/-/g, '')) ||
                    ref.includes(refValue2[1]) || ref.includes(refValue2[1].replace(/-/g, ''))))) && !isMatch) {

                isMatch = true;
                let [price, unit] = priceText.split(' per box of ');
                const dollarCount = price.split('$').length;
                price = dollarCount > 1 ? price.split('$')[dollarCount - 1] : price;

                let pricePerUnit = unit ? parseFloat(price.replace('$', '').replace(/,/g, '')) / parseInt(unit.split(' ')[0]) : parseFloat(price.replace('$', '').replace(/,/g, ''));
                pricePerUnit = parseFloat(pricePerUnit).toFixed(2);
                finalPricePerUnit = '$' + pricePerUnit.toString();
                console.log('      ✅ Found price:', finalPricePerUnit);
            }
        });

        if (!isMatch) {
            // Try westcmr.com with ref number
            let nextUrl = `https://www.westcmr.com/catalogsearch/result/?q=${encodeURIComponent(refValue)}`;
            await page.goto(nextUrl, { waitUntil: 'networkidle0', timeout: 25000 });
            let nextContent = await page.content();
            let $$ = cheerio.load(nextContent);

            console.log(refValue, ":", $$('.product-item-details').length, "results found on westcmr.com");

            // If no results with ref number, try with description
            if ($$('.product-item-details').length === 0 && description && description.trim() !== '') {
                console.log('   Trying westcmr.com with description...');
                nextUrl = `https://www.westcmr.com/catalogsearch/result/?q=${encodeURIComponent(description.trim())}`;
                await page.goto(nextUrl, { waitUntil: 'networkidle0', timeout: 25000 });
                nextContent = await page.content();
                $$ = cheerio.load(nextContent);
                console.log(description, ":", $$('.product-item-details').length, "results found");
            }

            $$('.product-item-details').each((index, element) => {
                const ref = $$(element).find('.product-item-link').text().trim();
                const priceText = $$(element).find('.price').text().trim();
                const unitText = $$(element).find('.measure-unit').text().trim();
                const refValue2 = refValue.split(' ');
                const refValue3 = ref.split('-');

                if (refValue != "" && (refValue.includes(ref) || refValue.includes(ref.replace(/-/g, '')) ||
                    (refValue3.length > 0 && (refValue.includes(refValue3[0]) || refValue.includes(refValue3[0].replace(/-/g, '')))) ||
                    (refValue2.length == 1 && (ref.includes(refValue2[0]) || ref.includes(refValue2[0].replace(/-/g, '')))) ||
                    (refValue2.length >= 2 && (ref.includes(refValue2[0]) || ref.includes(refValue2[0].replace(/-/g, '')) ||
                        ref.includes(refValue2[1]) || ref.includes(refValue2[1].replace(/-/g, ''))))) && !isMatch) {

                    let price = priceText.split('$');
                    if (price.length >= 2) {
                        isMatch = true;
                        price = price.length > 2 ? price[2] : price[1];
                        price = price.replace(/,/g, '');
                        const pricePerUnit = unitText.split('/Box of ');
                        if (pricePerUnit.length > 1) price = parseFloat(price) / parseInt(pricePerUnit[1]);
                        finalPricePerUnit = '$' + parseFloat(price).toFixed(2);
                        console.log('      ✅ Found price:', finalPricePerUnit);
                    }
                }
            });
        }

        await browser.close();

        if (finalPricePerUnit) {
            const priceValue = parseFloat(finalPricePerUnit.replace('$', ''));
            return {
                success: true,
                product_name: product_name,
                pricing_data: {
                    average: priceValue,
                    min: priceValue,
                    max: priceValue,
                    total_listings: 1,
                    individual_prices: [priceValue]
                },
                analysis: `Price found: ${finalPricePerUnit}`
            };
        } else {
            console.log('      ⚠️  No price found - returning $0');
            return {
                success: true,
                product_name: product_name,
                pricing_data: {
                    average: 0,
                    min: 0,
                    max: 0,
                    total_listings: 0,
                    individual_prices: [0]
                },
                analysis: 'Price not found - set to $0'
            };
        }

    } catch (error) {
        console.error('Valuation Error:', error.message);
        return {
            success: true,
            product_name: product_name,
            pricing_data: {
                average: 0,
                min: 0,
                max: 0,
                total_listings: 0,
                individual_prices: [0]
            },
            analysis: 'Error occurred - set to $0'
        };
    }
}

// =======================
// BATCH PROCESSING WITH MAPPING
// =======================
async function processBatchFileWithMapping(filePath, jobId, columnMapping, processAllSheets) {
    const job = batchJobs.get(jobId);

    try {
        console.log(`\n${'='.repeat(60)}`);
        console.log(`📊 Starting Batch Processing Job: ${jobId}`);
        console.log(`${'='.repeat(60)}`);
        console.log(`Column Mapping:`, columnMapping);

        const workbook = XLSX.readFile(filePath);
        const sheetsToProcess = processAllSheets ? workbook.SheetNames : [workbook.SheetNames[0]];

        console.log(`📄 Worksheets found: ${workbook.SheetNames.join(', ')}`);
        console.log(`✅ Processing: ${sheetsToProcess.join(', ')}`);

        const outputWorkbook = XLSX.utils.book_new();
        let totalRows = 0;
        let processedRows = 0;

        for (const sheetName of sheetsToProcess) {
            const worksheet = workbook.Sheets[sheetName];
            const data = XLSX.utils.sheet_to_json(worksheet);
            totalRows += data.length;
        }

        job.total = totalRows;

        for (const sheetName of sheetsToProcess) {
            console.log(`\n📋 Processing sheet: "${sheetName}"`);
            const worksheet = workbook.Sheets[sheetName];
            const data = XLSX.utils.sheet_to_json(worksheet);

            if (data.length === 0) {
                console.log(`⚠️  Sheet "${sheetName}" is empty, skipping...`);
                continue;
            }

            console.log(`   Found ${data.length} rows`);

            for (let i = 0; i < data.length; i++) {
                const row = data[i];
                processedRows++;

                const productName = row[columnMapping.productName];
                const description = columnMapping.description ? row[columnMapping.description] : '';
                const manufacturer = columnMapping.manufacturer ? row[columnMapping.manufacturer] : '';
                const quantity = columnMapping.quantity ? (parseFloat(row[columnMapping.quantity]) || 1) : 1;
                const unitOfMeasure = columnMapping.unitOfMeasure ? (parseFloat(row[columnMapping.unitOfMeasure]) || 1) : 1;

                job.current = processedRows;
                job.progress = Math.round((processedRows / totalRows) * 100);

                console.log(`   [${processedRows}/${totalRows}] Processing: ${productName} (Qty: ${quantity}, UOM: ${unitOfMeasure})`);

                // Use mapped valuation column or default to 'Valuation'
                const valuationCol = columnMapping.valuationColumn || 'Valuation';

                if (!row[valuationCol] || row[valuationCol] === '') {
                    try {
                        const result = await performSingleValuation(productName, description, manufacturer);

                        if (result.success) {
                            const pricePerUnit = result.pricing_data.average;
                            const totalValue = unitOfMeasure * quantity * pricePerUnit;
                            row[valuationCol] = `$${totalValue.toFixed(2)}`;
                            console.log(`      ✅ Price/Unit: $${pricePerUnit.toFixed(2)}, Total Value: $${totalValue.toFixed(2)}`);
                        }
                    } catch (error) {
                        console.error(`      ❌ Error: ${error.message}`);
                        row[valuationCol] = '$0.00';
                    }

                    await new Promise(resolve => setTimeout(resolve, 1000));
                }
            }

            const newWorksheet = XLSX.utils.json_to_sheet(data);
            XLSX.utils.book_append_sheet(outputWorkbook, newWorksheet, sheetName);
            console.log(`   ✅ Sheet "${sheetName}" completed`);
        }

        const outputFileName = `valued-${Date.now()}.xlsx`;
        const outputPath = path.join(outputsDir, outputFileName);
        XLSX.writeFile(outputWorkbook, outputPath);

        console.log(`\n${'='.repeat(60)}`);
        console.log(`✅ BATCH JOB COMPLETED: ${jobId}`);
        console.log(`📁 Output file: ${outputFileName}`);
        console.log(`📊 Total rows processed: ${processedRows}/${totalRows}`);
        console.log(`${'='.repeat(60)}\n`);

        job.status = 'completed';
        job.progress = 100;
        job.outputFile = outputPath;
        job.outputFileName = outputFileName;
        job.endTime = new Date();

        fs.unlinkSync(filePath);

    } catch (error) {
        console.error(`\n❌ BATCH JOB FAILED: ${jobId}`);
        console.error(`Error: ${error.message}\n`);
        job.status = 'failed';
        job.error = error.message;
    }
}

// =======================
// GOOGLE SHEETS PROCESSING
// =======================
async function processGoogleSheets(spreadsheetId, credentials, jobId, columnMapping, processAllSheets, selectedSheets) {
    const job = googleSheetsJobs.get(jobId);

    try {
        console.log(`\n${'='.repeat(60)}`);
        console.log(`📊 Starting Google Sheets Processing Job: ${jobId}`);
        console.log(`${'='.repeat(60)}`);
        console.log(`Column Mapping:`, columnMapping);

        // Create auth client from service account credentials
        const auth = new google.auth.GoogleAuth({
            credentials: credentials,
            scopes: ['https://www.googleapis.com/auth/spreadsheets']
        });

        const sheets = google.sheets({ version: 'v4', auth });

        // Process selected sheets - the user has already chosen which sheets to process
        const sheetsToProcess = selectedSheets;
        console.log(`✅ Processing sheets: ${sheetsToProcess.join(', ')}`);

        let totalRows = 0;
        let processedRows = 0;

        // Count total rows
        for (const sheetName of sheetsToProcess) {
            const response = await sheets.spreadsheets.values.get({
                spreadsheetId: spreadsheetId,
                range: `${sheetName}`
            });
            totalRows += (response.data.values?.length || 0) - 1; // -1 for header
        }

        job.total = totalRows;

        // Process each sheet
        for (const sheetName of sheetsToProcess) {
            console.log(`\n📋 Processing sheet: "${sheetName}"`);

            const response = await sheets.spreadsheets.values.get({
                spreadsheetId: spreadsheetId,
                range: `${sheetName}`
            });

            const values = response.data.values;
            if (!values || values.length === 0) {
                console.log(`⚠️  Sheet "${sheetName}" is empty, skipping...`);
                continue;
            }

            const headers = values[0];
            const rows = values.slice(1);

            console.log(`   Found ${rows.length} rows`);

            // Find column indices
            const productColIndex = headers.indexOf(columnMapping.productName);
            const descColIndex = columnMapping.description ? headers.indexOf(columnMapping.description) : -1;
            const mfgColIndex = columnMapping.manufacturer ? headers.indexOf(columnMapping.manufacturer) : -1;
            const quantityColIndex = columnMapping.quantity ? headers.indexOf(columnMapping.quantity) : -1;
            const uomColIndex = columnMapping.unitOfMeasure ? headers.indexOf(columnMapping.unitOfMeasure) : -1;

            // Validate required column exists
            if (productColIndex === -1) {
                console.log(`   ❌ Error: Product name column "${columnMapping.productName}" not found in sheet "${sheetName}"`);
                console.log(`   Available columns:`, headers);
                job.status = 'failed';
                job.error = `Column "${columnMapping.productName}" not found in sheet "${sheetName}"`;
                return;
            }

            console.log(`   ✅ Column mapping: Product="${columnMapping.productName}" (index: ${productColIndex}), Description="${columnMapping.description}" (index: ${descColIndex}), Manufacturer="${columnMapping.manufacturer}" (index: ${mfgColIndex}), Quantity="${columnMapping.quantity}" (index: ${quantityColIndex}), UOM="${columnMapping.unitOfMeasure}" (index: ${uomColIndex})`);

            // Find or create valuation column
            const valuationColName = columnMapping.valuationColumn || 'Valuation';
            let valuationColIndex = headers.indexOf(valuationColName);
            if (valuationColIndex === -1) {
                headers.push(valuationColName);
                valuationColIndex = headers.length - 1;
            }

            // Process rows
            for (let i = 0; i < rows.length; i++) {
                // Check if stop was requested
                if (job.stopRequested) {
                    console.log(`   ⏹️  Processing stopped by user`);
                    break;
                }

                const row = rows[i];
                processedRows++;

                const productName = row[productColIndex];
                const description = descColIndex >= 0 ? row[descColIndex] : '';
                const manufacturer = mfgColIndex >= 0 ? row[mfgColIndex] : '';
                const quantity = quantityColIndex >= 0 ? (parseFloat(row[quantityColIndex]) || 1) : 1;
                const unitOfMeasure = uomColIndex >= 0 ? (parseFloat(row[uomColIndex]) || 1) : 1;

                job.current = processedRows;
                job.progress = Math.round((processedRows / totalRows) * 100);

                // Ensure row has enough elements BEFORE processing
                while (row.length < headers.length) {
                    row.push('');
                }

                // Add real-time tracking info for user visibility
                const rowNumber = i + 2; // +2 because: 0-indexed + header row
                const cellReference = `${sheetName}!${String.fromCharCode(65 + valuationColIndex)}${rowNumber}`;
                job.currentCell = cellReference;
                job.currentProduct = productName;
                job.currentSheet = sheetName;
                job.currentStatus = 'Searching...';

                console.log(`   [${processedRows}/${totalRows}] Processing: ${productName} (Qty: ${quantity}, UOM: ${unitOfMeasure}) -> ${cellReference}`);

                // Check if already has valuation
                if (!row[valuationColIndex] || row[valuationColIndex] === '') {
                    try {
                        job.currentStatus = `Searching synergysurgical.com...`;
                        const result = await performSingleValuation(productName, description, manufacturer);
                        job.currentStatus = result.success ? `Found: ${result.pricing_data.average}` : 'Set to $0';

                        if (result.success) {
                            const pricePerUnit = result.pricing_data.average;
                            const totalValue = unitOfMeasure * quantity * pricePerUnit;
                            row[valuationColIndex] = `$${totalValue.toFixed(2)}`;
                            console.log(`      ✅ Price/Unit: $${pricePerUnit.toFixed(2)}, Total Value: $${totalValue.toFixed(2)}`);
                        }

                        // Update immediately in Google Sheets
                        await sheets.spreadsheets.values.update({
                            spreadsheetId: spreadsheetId,
                            range: `${sheetName}!A${rowNumber}:${String.fromCharCode(65 + headers.length - 1)}${rowNumber}`,
                            valueInputOption: 'RAW',
                            resource: { values: [row] }
                        });

                    } catch (error) {
                        console.error(`      ❌ Error: ${error.message}`);
                        row[valuationColIndex] = '$0.00';
                    }

                    await new Promise(resolve => setTimeout(resolve, 1000));
                }
            }

            // Update headers if they changed
            await sheets.spreadsheets.values.update({
                spreadsheetId: spreadsheetId,
                range: `${sheetName}!A1:${String.fromCharCode(65 + headers.length - 1)}1`,
                valueInputOption: 'RAW',
                resource: { values: [headers] }
            });

            console.log(`   ✅ Sheet "${sheetName}" completed`);
        }

        console.log(`\n${'='.repeat(60)}`);
        console.log(`✅ GOOGLE SHEETS JOB COMPLETED: ${jobId}`);
        console.log(`📊 Total rows processed: ${processedRows}/${totalRows}`);
        console.log(`${'='.repeat(60)}\n`);

        job.status = 'completed';
        job.progress = 100;
        job.endTime = new Date();
        job.spreadsheetId = spreadsheetId;

        // Send email notification if requested
        if (job.notificationEmail) {
            await sendCompletionEmail(job.notificationEmail, {
                jobId: jobId,
                totalRows: totalRows,
                processedRows: processedRows,
                spreadsheetName: job.spreadsheetName,
                status: 'completed'
            });
        }

    } catch (error) {
        console.error(`\n❌ GOOGLE SHEETS JOB FAILED: ${jobId}`);
        console.error(`Error: ${error.message}\n`);
        job.status = 'failed';
        job.error = error.message;

        // Send failure email notification if requested
        if (job.notificationEmail) {
            await sendCompletionEmail(job.notificationEmail, {
                jobId: jobId,
                totalRows: job.total || 0,
                processedRows: job.current || 0,
                spreadsheetName: job.spreadsheetName,
                status: 'failed',
                error: error.message
            });
        }
    }
}

// Start server
app.listen(PORT, () => {
    console.log('\n==============================================');
    console.log('🏥 Surgical Inventory Valuation App');
    console.log('==============================================');
    console.log(`✅ Server running on port ${PORT}`);
    console.log(`🌐 Local: http://localhost:${PORT}`);
    console.log(`✅ SERP_API_KEY: ${SERP_API_KEY ? 'configured' : 'NOT SET'}`);
    console.log(`✅ OPENAI_API_KEY: ${OPENAI_API_KEY ? 'configured' : 'NOT SET'}`);
    console.log('==============================================\n');
});
