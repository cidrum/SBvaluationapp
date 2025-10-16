const express = require('express');
const axios = require('axios');
const path = require('path');
const multer = require('multer');
const XLSX = require('xlsx');
const fs = require('fs');
const { google } = require('googleapis');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));

// Create uploads directory if it doesn't exist
const uploadsDir = path.join(__dirname, 'uploads');
const outputsDir = path.join(__dirname, 'outputs');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir);
if (!fs.existsSync(outputsDir)) fs.mkdirSync(outputsDir);

// Configure multer for file uploads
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
        if (ext === '.csv' || ext === '.xlsx' || ext === '.xls') {
            cb(null, true);
        } else {
            cb(new Error('Only CSV and Excel files are allowed'));
        }
    }
});

// Configuration
const SERP_API_KEY = process.env.SERP_API_KEY;
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

// Store batch processing jobs
const batchJobs = new Map();

// Routes
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Serve processed files for download
app.use('/outputs', express.static(outputsDir));

// Single valuation endpoint
app.post('/valuation', async (req, res) => {
    try {
        const { product_name, description, manufacturer } = req.body;

        if (!product_name || product_name.trim() === '') {
            return res.status(400).json({ error: 'Product name is required' });
        }

        const result = await performSingleValuation(product_name, description, manufacturer);
        return res.json(result);

    } catch (error) {
        console.error('Unexpected Error:', error);
        return res.status(500).json({
            error: `An unexpected error occurred: ${error.message}`
        });
    }
});

// Batch CSV/Excel upload endpoint
app.post('/batch-upload', upload.single('file'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No file uploaded' });
        }

        const processAllSheets = req.body.processAllSheets === 'true';
        const jobId = Date.now().toString();

        // Initialize job tracking
        batchJobs.set(jobId, {
            status: 'processing',
            progress: 0,
            total: 0,
            current: 0,
            startTime: new Date(),
            fileName: req.file.originalname
        });

        // Process file asynchronously
        processBatchFile(req.file.path, jobId, processAllSheets);

        return res.json({
            success: true,
            jobId: jobId,
            message: 'File uploaded successfully. Processing started.'
        });

    } catch (error) {
        console.error('Upload Error:', error);
        return res.status(500).json({
            error: `Upload failed: ${error.message}`
        });
    }
});

// Check batch job status
app.get('/batch-status/:jobId', (req, res) => {
    const jobId = req.params.jobId;
    const job = batchJobs.get(jobId);

    if (!job) {
        return res.status(404).json({ error: 'Job not found' });
    }

    return res.json(job);
});

// Download processed file
app.get('/batch-download/:jobId', (req, res) => {
    const jobId = req.params.jobId;
    const job = batchJobs.get(jobId);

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

// Perform single valuation
async function performSingleValuation(product_name, description, manufacturer) {
    // Build search query
    let searchQuery = product_name.trim();
    if (description && description.trim() !== '' && description !== 'No description available') {
        searchQuery += ` ${description.trim()}`;
    }
    if (manufacturer && manufacturer.trim() !== '') {
        searchQuery += ` ${manufacturer.trim()}`;
    }
    searchQuery += ' site:synergysurgical.com OR site:westcmr.com';

    console.log('Search Query:', searchQuery);

    // Fetch market pricing data using SerpAPI
    let prices = [];
    try {
        const serpResponse = await axios.get('https://serpapi.com/search.json', {
            params: {
                q: searchQuery,
                engine: 'google',
                api_key: SERP_API_KEY,
            },
            timeout: 30000
        });

        const serpData = serpResponse.data;
        console.log('SerpAPI Results:', serpData.organic_results?.length || 0, 'results found');

        if (serpData.organic_results && Array.isArray(serpData.organic_results)) {
            for (const item of serpData.organic_results) {
                if (item.rich_snippet?.bottom?.detected_extensions) {
                    const detected = item.rich_snippet.bottom.detected_extensions;

                    if (detected.price) {
                        const priceStr = detected.price;
                        const priceVal = parseFloat(priceStr.replace(/[^0-9.]/g, ''));
                        if (priceVal > 0) prices.push(priceVal);
                    } else if (detected.price_from && detected.price_to) {
                        const fromPrice = parseFloat(detected.price_from);
                        const toPrice = parseFloat(detected.price_to);
                        const midpoint = (fromPrice + toPrice) / 2;
                        if (midpoint > 0) prices.push(midpoint);
                    }
                }
            }
        }

        if (prices.length === 0) {
            return {
                success: false,
                error: 'not found',
                product_name: product_name,
                pricing_data: null,
                analysis: 'not found'
            };
        }

    } catch (error) {
        console.error('SerpAPI Error:', error.message);
        return {
            success: false,
            error: 'not found',
            product_name: product_name,
            pricing_data: null,
            analysis: 'not found'
        };
    }

    // Calculate statistics
    const average = prices.reduce((a, b) => a + b, 0) / prices.length;
    const minPrice = Math.min(...prices);
    const maxPrice = Math.max(...prices);
    const totalListings = prices.length;
    const priceString = prices.map(p => `$${p.toFixed(2)}`).join(', ');

    // Generate AI analysis using OpenAI
    let analysis = '';
    try {
        const prompt = `You are an expert eCommerce product analyst. Based on the product and pricing data below, provide a clear and professional analysis in the following format:

Product: ${product_name}
Description: ${description || 'Not provided'}
Manufacturer: ${manufacturer || 'Not provided'}

Market Prices Found: ${priceString}
Stats: Avg: $${average.toFixed(2)} | Min: $${minPrice.toFixed(2)} | Max: $${maxPrice.toFixed(2)} | Listings: ${totalListings}

1. Estimated Market Value: (brief, based on avg and range)
2. Market Analysis: (brief insight about pricing trends and competitiveness)
3. Recommendation: (brief recommendation for buying/selling strategy)`;

        const openaiResponse = await axios.post(
            'https://api.openai.com/v1/chat/completions',
            {
                model: 'gpt-4',
                messages: [
                    {
                        role: 'system',
                        content: 'You are an expert eCommerce product analyst specializing in surgical equipment valuation.'
                    },
                    { role: 'user', content: prompt }
                ],
                temperature: 0.7
            },
            {
                headers: {
                    'Authorization': `Bearer ${OPENAI_API_KEY}`,
                    'Content-Type': 'application/json'
                },
                timeout: 30000
            }
        );

        analysis = openaiResponse.data.choices[0].message.content;

    } catch (error) {
        console.error('OpenAI Error:', error.message);
        analysis = `Market Value: $${average.toFixed(2)} (Avg) | Range: $${minPrice.toFixed(2)} - $${maxPrice.toFixed(2)} | Based on ${totalListings} listings`;
    }

    return {
        success: true,
        product_name: product_name,
        pricing_data: {
            average: parseFloat(average.toFixed(2)),
            min: parseFloat(minPrice.toFixed(2)),
            max: parseFloat(maxPrice.toFixed(2)),
            total_listings: totalListings,
            individual_prices: prices.map(p => parseFloat(p.toFixed(2)))
        },
        analysis: analysis
    };
}

// Process batch file
async function processBatchFile(filePath, jobId, processAllSheets) {
    const job = batchJobs.get(jobId);

    try {
        console.log(`\n${'='.repeat(60)}`);
        console.log(`📊 Starting Batch Processing Job: ${jobId}`);
        console.log(`${'='.repeat(60)}`);

        // Read the file
        const workbook = XLSX.readFile(filePath);
        const sheetsToProcess = processAllSheets ? workbook.SheetNames : [workbook.SheetNames[0]];

        console.log(`📄 Worksheets found: ${workbook.SheetNames.join(', ')}`);
        console.log(`✅ Processing: ${sheetsToProcess.join(', ')}`);

        const outputWorkbook = XLSX.utils.book_new();
        let totalRows = 0;
        let processedRows = 0;

        // Count total rows first
        for (const sheetName of sheetsToProcess) {
            const worksheet = workbook.Sheets[sheetName];
            const data = XLSX.utils.sheet_to_json(worksheet);
            totalRows += data.length;
        }

        job.total = totalRows;

        // Process each sheet
        for (const sheetName of sheetsToProcess) {
            console.log(`\n📋 Processing sheet: "${sheetName}"`);

            const worksheet = workbook.Sheets[sheetName];
            const data = XLSX.utils.sheet_to_json(worksheet);

            if (data.length === 0) {
                console.log(`⚠️  Sheet "${sheetName}" is empty, skipping...`);
                continue;
            }

            console.log(`   Found ${data.length} rows`);

            // Find product name column (case-insensitive)
            const headers = Object.keys(data[0]);
            const productCol = headers.find(h =>
                h.toLowerCase().includes('product') ||
                h.toLowerCase().includes('name') ||
                h.toLowerCase().includes('item')
            );
            const descCol = headers.find(h => h.toLowerCase().includes('description'));
            const mfgCol = headers.find(h => h.toLowerCase().includes('manufacturer') || h.toLowerCase().includes('mfg'));

            if (!productCol) {
                console.log(`❌ No product name column found in "${sheetName}"`);
                continue;
            }

            console.log(`   Using columns: Product="${productCol}", Desc="${descCol || 'N/A'}", Mfg="${mfgCol || 'N/A'}"`);

            // Process each row
            for (let i = 0; i < data.length; i++) {
                const row = data[i];
                processedRows++;

                const productName = row[productCol];
                const description = descCol ? row[descCol] : '';
                const manufacturer = mfgCol ? row[mfgCol] : '';

                // Update progress
                job.current = processedRows;
                job.progress = Math.round((processedRows / totalRows) * 100);

                console.log(`   [${processedRows}/${totalRows}] Processing: ${productName}`);

                // Check if valuation column exists and is empty
                if (!row['Valuation'] || row['Valuation'] === '') {
                    try {
                        const result = await performSingleValuation(productName, description, manufacturer);

                        if (result.success) {
                            row['Valuation'] = `$${result.pricing_data.average.toFixed(2)}`;
                            row['Min Price'] = `$${result.pricing_data.min.toFixed(2)}`;
                            row['Max Price'] = `$${result.pricing_data.max.toFixed(2)}`;
                            row['Listings Found'] = result.pricing_data.total_listings;
                            row['Analysis'] = result.analysis;
                            console.log(`      ✅ Valued at: ${row['Valuation']}`);
                        } else {
                            row['Valuation'] = 'not found';
                            row['Min Price'] = 'not found';
                            row['Max Price'] = 'not found';
                            row['Listings Found'] = 0;
                            row['Analysis'] = 'not found';
                            console.log(`      ⚠️  Not found`);
                        }
                    } catch (error) {
                        console.error(`      ❌ Error: ${error.message}`);
                        row['Valuation'] = 'not found';
                        row['Min Price'] = 'not found';
                        row['Max Price'] = 'not found';
                        row['Listings Found'] = 0;
                        row['Analysis'] = 'error';
                    }

                    // Small delay to avoid rate limiting
                    await new Promise(resolve => setTimeout(resolve, 1000));
                }
            }

            // Add processed sheet to output workbook
            const newWorksheet = XLSX.utils.json_to_sheet(data);
            XLSX.utils.book_append_sheet(outputWorkbook, newWorksheet, sheetName);
            console.log(`   ✅ Sheet "${sheetName}" completed`);
        }

        // Save output file
        const outputFileName = `valued-${Date.now()}.xlsx`;
        const outputPath = path.join(outputsDir, outputFileName);
        XLSX.writeFile(outputWorkbook, outputPath);

        console.log(`\n${'='.repeat(60)}`);
        console.log(`✅ BATCH JOB COMPLETED: ${jobId}`);
        console.log(`📁 Output file: ${outputFileName}`);
        console.log(`📊 Total rows processed: ${processedRows}/${totalRows}`);
        console.log(`${'='.repeat(60)}\n`);

        // Update job status
        job.status = 'completed';
        job.progress = 100;
        job.outputFile = outputPath;
        job.outputFileName = outputFileName;
        job.endTime = new Date();

        // Clean up uploaded file
        fs.unlinkSync(filePath);

    } catch (error) {
        console.error(`\n❌ BATCH JOB FAILED: ${jobId}`);
        console.error(`Error: ${error.message}\n`);

        job.status = 'failed';
        job.error = error.message;
    }
}

// Start server
app.listen(PORT, () => {
    console.log('\n==============================================');
    console.log('🏥 Surgical Inventory Valuation App');
    console.log('==============================================');
    console.log(`✅ Server running on port ${PORT}`);
    console.log(`🌐 Local: http://localhost:${PORT}`);

    if (!SERP_API_KEY) {
        console.log('⚠️  WARNING: SERP_API_KEY is not set!');
    } else {
        console.log('✅ SERP_API_KEY is configured');
    }

    if (!OPENAI_API_KEY) {
        console.log('⚠️  WARNING: OPENAI_API_KEY is not set!');
    } else {
        console.log('✅ OPENAI_API_KEY is configured');
    }

    console.log('==============================================\n');
});
