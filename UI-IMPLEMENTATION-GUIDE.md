# 🎨 UI Implementation Guide

## Overview
The frontend needs to support 3 modes with column mapping for Batch and Google Sheets.

---

## 🎯 Required UI Components

### 1. Three Tabs
- **Single Product** (Already exists)
- **Batch Upload** (Enhanced with column mapping)
- **Google Sheets** (NEW!)

### 2. Batch Upload Enhancements

#### Step 1: File Upload
```
[Drag & Drop Area]
☐ Process all worksheets
```

#### Step 2: Column Mapping (NEW!)
After file upload, show:
```
Map Your Columns:

Product Name: [Dropdown: Select column] *Required
Description:  [Dropdown: Select column or "None"]
Manufacturer: [Dropdown: Select column or "None"]

Detected Columns: Column1, Column2, Column3...

[Cancel] [Start Processing →]
```

#### Step 3: Processing
```
Progress: [████████░░] 80%
Processing: 45 of 100 rows
[Download Valued File] (when complete)
```

### 3. Google Sheets Tab (NEW!)

#### Step 1: Connection Form
```
📊 Connect to Google Sheets

Spreadsheet ID: [________________]
ℹ️ Found in URL: docs.google.com/spreadsheets/d/SPREADSHEET_ID/edit

Service Account Credentials (JSON):
[Text area for pasting JSON]

ℹ️ How to get credentials:
1. Go to Google Cloud Console
2. Create Service Account
3. Download JSON key
4. Share your Google Sheet with the service account email

[Connect to Sheet]
```

#### Step 2: Column Mapping
After successful connection:
```
Connected to: [Spreadsheet Name]

Available Sheets: ☐ Sheet1  ☐ Sheet2  ☐ Sheet3
☑ Process all sheets

Map Your Columns:

Product Name: [Dropdown: Column headers] *Required
Description:  [Dropdown: Column headers or "None"]
Manufacturer: [Dropdown: Column headers or "None"]

Detected Headers: Name, Desc, Mfg, Qty...

[Disconnect] [Start Processing →]
```

#### Step 3: Processing
```
Progress: [████████░░] 80%
Processing: 45 of 100 rows

✅ Values are being written directly to your Google Sheet!
Check your spreadsheet to see updates in real-time.

[View Spreadsheet] [Done]
```

---

## 📋 User Flow Diagrams

### Batch Upload Flow:
```
1. Upload File
   ↓
2. Show Headers → User Maps Columns
   ↓
3. User Clicks "Start Processing"
   ↓
4. Progress Tracking
   ↓
5. Download Valued File
```

### Google Sheets Flow:
```
1. Enter Spreadsheet ID + Credentials
   ↓
2. Connect → Show Sheets & Headers
   ↓
3. User Maps Columns
   ↓
4. User Selects Sheets
   ↓
5. User Clicks "Start Processing"
   ↓
6. Progress Tracking
   ↓
7. Values Written to Google Sheet
   ↓
8. Done (no download needed!)
```

---

## 🔧 Key JavaScript Functions Needed

### Batch Upload (Enhanced)
```javascript
// Step 1: Upload and get headers
async function uploadBatchFile(file) {
    const formData = new FormData();
    formData.append('file', file);

    const response = await fetch('/batch-get-headers', {
        method: 'POST',
        body: formData
    });

    const data = await response.json();
    // data.fileId, data.headers, data.sheetNames

    showColumnMapping(data);
}

// Step 2: Show column mapping UI
function showColumnMapping(data) {
    // Create dropdowns for each column
    // Product Name: <select with headers>
    // Description: <select with headers + "None">
    // Manufacturer: <select with headers + "None">
}

// Step 3: Start processing with mapping
async function startBatchProcessing(fileId, columnMapping, processAllSheets) {
    const response = await fetch('/batch-start-processing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            fileId,
            columnMapping,
            processAllSheets
        })
    });

    const data = await response.json();
    // data.jobId

    monitorProgress(data.jobId, 'batch');
}
```

### Google Sheets (NEW!)
```javascript
// Step 1: Connect
async function connectGoogleSheets(spreadsheetId, credentials) {
    const response = await fetch('/sheets-connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            spreadsheetId,
            credentials
        })
    });

    const data = await response.json();
    // data.connectionId, data.headers, data.sheetNames, data.spreadsheetName

    showSheetsColumnMapping(data);
}

// Step 2: Show column mapping
function showSheetsColumnMapping(data) {
    // Show spreadsheet name
    // Show checkboxes for sheets
    // Show column mapping dropdowns
}

// Step 3: Start processing
async function startSheetsProcessing(connectionId, columnMapping, processAllSheets, selectedSheets) {
    const response = await fetch('/sheets-start-processing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            connectionId,
            columnMapping,
            processAllSheets,
            selectedSheets
        })
    });

    const data = await response.json();
    // data.jobId

    monitorProgress(data.jobId, 'sheets');
}

// Monitor progress (works for both)
async function monitorProgress(jobId, type) {
    const endpoint = type === 'sheets' ? '/sheets-status/' : '/batch-status/';

    const interval = setInterval(async () => {
        const response = await fetch(endpoint + jobId);
        const job = await response.json();

        // Update UI with job.progress, job.current, job.total

        if (job.status === 'completed') {
            clearInterval(interval);
            showComplete(job, type);
        }
    }, 2000);
}
```

---

## 🎨 Styling Considerations

### Column Mapping Section
```css
.column-mapping {
    background: #f8f9fa;
    padding: 20px;
    border-radius: 8px;
    margin: 20px 0;
}

.mapping-row {
    display: grid;
    grid-template-columns: 150px 1fr;
    gap: 15px;
    margin-bottom: 15px;
}

.mapping-row label {
    font-weight: 600;
    padding-top: 8px;
}

.mapping-row select {
    padding: 10px;
    border: 2px solid #e0e0e0;
    border-radius: 6px;
}
```

### Google Sheets Form
```css
.sheets-form {
    background: white;
    padding: 25px;
    border-radius: 12px;
    box-shadow: 0 2px 10px rgba(0,0,0,0.1);
}

.credentials-textarea {
    width: 100%;
    min-height: 200px;
    font-family: monospace;
    font-size: 0.9em;
}

.sheet-checkbox {
    display: inline-flex;
    align-items: center;
    margin-right: 15px;
    margin-bottom: 10px;
}
```

---

## ✅ Validation Rules

### Batch Upload
- ✅ File must be uploaded
- ✅ Product Name column must be mapped
- ✅ Description & Manufacturer are optional

### Google Sheets
- ✅ Spreadsheet ID must not be empty
- ✅ Credentials must be valid JSON
- ✅ At least one sheet must be selected
- ✅ Product Name column must be mapped

---

## 🚀 Implementation Steps

1. **Create Tab Structure**
   - Add third tab button for "Google Sheets"
   - Wire up tab switching

2. **Enhance Batch Upload**
   - Add hidden column mapping section
   - Show after file upload
   - Collect mapping before processing

3. **Create Google Sheets Tab**
   - Connection form (ID + Credentials)
   - Sheet selection checkboxes
   - Column mapping interface
   - Progress display

4. **Wire Up API Calls**
   - Batch: /batch-get-headers → /batch-start-processing
   - Sheets: /sheets-connect → /sheets-start-processing
   - Both: Monitor progress endpoints

5. **Test Flows**
   - Single product (existing)
   - Batch with column mapping (enhanced)
   - Google Sheets full flow (new)

---

## 📱 Responsive Design

Ensure all three modes work on:
- Desktop (primary)
- Tablet (column mapping might stack)
- Mobile (tabs stack vertically)

---

## 🎯 Success Criteria

✅ User can map columns manually for batch files
✅ User can connect to Google Sheets with service account
✅ User can map columns for Google Sheets
✅ User can select which sheets to process
✅ Progress tracking works for all modes
✅ Google Sheets values update in real-time
✅ Batch files download with valuations
✅ All error states handled gracefully

---

**Next Step**: Implement the complete HTML with all components integrated.
