# 📊 Batch Processing Guide

## Overview

The Surgical Valuation App now supports **batch processing** of CSV and Excel files! Upload an entire inventory spreadsheet and automatically value all products.

---

## ✨ Key Features

### 🔄 Automatic Processing
- Upload CSV or Excel files (.csv, .xlsx, .xls)
- Automatically detect product information columns
- Value all rows without existing valuations
- **Never leave a row empty** - fills "not found" if pricing unavailable

### 📑 Multi-Worksheet Support
- Process all worksheets in an Excel file
- Or just process the first worksheet
- Each worksheet is processed independently

### 📈 Real-Time Progress Tracking
- Live progress bar showing percentage complete
- Current row count (e.g., "Processing: 45 of 100 rows")
- Automatic download when complete

### 📥 Download Results
- Get a new Excel file with valuations added
- Original data preserved
- New columns added:
  - `Valuation` - Average market price
  - `Min Price` - Lowest price found
  - `Max Price` - Highest price found
  - `Listings Found` - Number of listings discovered
  - `Analysis` - AI-generated market analysis

---

## 📋 File Requirements

### Required Columns

Your file must have at least ONE of these columns for product identification:
- `Product Name` or `Product` or `Name` or `Item`

### Optional Columns (Improves Accuracy)

- `Description` - Product description, model number, specifications
- `Manufacturer` or `Mfg` - Manufacturer name (e.g., Stryker, Medtronic)

### Column Name Detection

Column detection is **case-insensitive** and **flexible**:
- "product name" = "Product Name" = "PRODUCT NAME" ✅
- "item" = "Item" = "ITEM" ✅
- "description" = "Description" = "DESC" ✅

---

## 🎯 How It Works

### Step 1: Prepare Your File

Example CSV structure:
```csv
Product Name,Description,Manufacturer,Quantity
Stryker Hip System,Acetabular Cup 54mm,Stryker,5
Medtronic Pacemaker,Model XYZ,Medtronic,2
DePuy Knee Implant,Size Large,DePuy,3
```

### Step 2: Upload

1. Visit **https://valuation.cidrum.com**
2. Click the **"Batch Upload (CSV/Excel)"** tab
3. Drag & drop your file or click to browse
4. Check **"Process all worksheets"** if you want all sheets (Excel only)
5. Click **"Start Batch Valuation"**

### Step 3: Wait for Processing

- Progress bar updates every 2 seconds
- Shows current row being processed
- Processing time: ~1-2 seconds per product
  - 10 rows = ~15-20 seconds
  - 50 rows = ~1.5-2 minutes
  - 100 rows = ~3-4 minutes

### Step 4: Download

- When complete, click **"Download Valued File"**
- File downloads automatically as `valued-{timestamp}.xlsx`

---

## 📝 Output Format

Your original file plus these new columns:

| Original Columns | NEW: Valuation | NEW: Min Price | NEW: Max Price | NEW: Listings Found | NEW: Analysis |
|-----------------|----------------|----------------|----------------|---------------------|---------------|
| Product data... | $1,250.00      | $950.00        | $1,500.00      | 5                   | AI analysis...|
| Product data... | not found      | not found      | not found      | 0                   | not found     |

### Valuation Values

- **$X.XX** - Average market price found
- **"not found"** - No pricing data available for this product

**Important**: NO row will be left blank! Every row gets either:
- A valuation price, OR
- "not found"

---

## 🔍 How Pricing Works

### 1. Search Strategy
For each product, the system:
1. Builds a search query using product name, description, and manufacturer
2. Searches medical equipment suppliers:
   - synergysurgical.com
   - westcmr.com
3. Extracts pricing data from search results

### 2. Price Calculation
- **Average**: Mean of all prices found
- **Min**: Lowest price
- **Max**: Highest price
- **Listings**: Total number of listings found

### 3. AI Analysis
Uses OpenAI GPT-4 to generate:
- Estimated market value
- Pricing trends analysis
- Buying/selling recommendations

---

## ⚙️ Processing Options

### Option: Process All Worksheets

**Checked ✅** (Excel files only)
- All worksheets in the file are processed
- Each worksheet is analyzed independently
- All worksheets are included in the output file

**Unchecked ☐** (Default)
- Only the first worksheet is processed
- Faster processing for large files

---

## 💡 Tips for Best Results

### 1. **Use Descriptive Product Names**
✅ Good: "Stryker Hip Replacement System Acetabular Cup 54mm"
❌ Bad: "Item 1"

### 2. **Include Manufacturer**
Adding manufacturer improves search accuracy
- "Stryker Hip System" → Better results
- "Hip System" → Less accurate

### 3. **Add Descriptions**
Model numbers and specifications help:
- "Pacemaker Model XYZ-123" → More specific
- "Pacemaker" → Too generic

### 4. **Clean Your Data**
- Remove special characters from product names
- Spell out abbreviations when possible
- Use consistent naming conventions

### 5. **Start Small**
Test with 5-10 rows first to verify:
- Column names are detected correctly
- Pricing data is accurate
- Format meets your needs

---

## 🐛 Troubleshooting

### "No product name column found"

**Problem**: The system couldn't find a column for product names

**Solution**:
- Rename your column to one of these:
  - `Product Name`
  - `Product`
  - `Name`
  - `Item`

### Many "not found" Results

**Problem**: Too many products returning "not found"

**Possible Causes**:
1. Product names are too generic
2. Products don't exist on targeted supplier sites
3. Misspelled product names

**Solutions**:
- Add more specific product descriptions
- Include manufacturer names
- Verify product names are spelled correctly
- Try single-product search first to test

### Slow Processing

**Normal Speed**: 1-2 seconds per product

**If Slower**:
- API rate limiting (intentional 1-second delay between products)
- Large number of search results per product
- This is expected behavior to avoid overwhelming APIs

### Upload Failed

**Check**:
- File format is .csv, .xlsx, or .xls
- File is not corrupted
- File size is reasonable (< 10MB recommended)

---

## 📊 Example Use Cases

### Use Case 1: Entire Inventory Valuation
**Scenario**: You have 200 surgical instruments to value

**Steps**:
1. Export inventory to Excel
2. Upload to batch processor
3. Wait ~6-8 minutes
4. Download valued inventory
5. Use for insurance, sale, or record-keeping

### Use Case 2: Purchase Decision
**Scenario**: Considering buying bulk inventory, need quick valuations

**Steps**:
1. Get product list from seller
2. Convert to CSV
3. Batch process
4. Compare valuations to asking price
5. Make informed purchase decision

### Use Case 3: Multi-Location Inventory
**Scenario**: Multiple warehouses, each on separate worksheet

**Steps**:
1. Create Excel with one sheet per location
2. Check "Process all worksheets"
3. Upload and process
4. Download with all locations valued
5. Analyze by location

---

## 🔐 Data Privacy

### What Happens to Your Data

1. **Upload**: File temporarily stored on server
2. **Processing**: Data sent to external APIs:
   - SerpAPI (search)
   - OpenAI (analysis)
3. **Download**: Processed file available
4. **Cleanup**: Original upload file deleted after processing
5. **Storage**: Processed files stored temporarily for download

### Sensitive Data

**Do NOT include**:
- Customer personal information
- Payment details
- Proprietary formulas
- Trade secrets

**Safe to Include**:
- Product names
- Descriptions
- Manufacturers
- Quantities (optional)
- Internal SKUs

---

## 💰 Cost Considerations

### Per-Product Cost: ~$0.03

**Breakdown**:
- SerpAPI: Free tier (100 searches/month)
- OpenAI GPT-4: ~$0.03 per product

**Examples**:
- 10 products = $0.30
- 50 products = $1.50
- 100 products = $3.00
- 500 products = $15.00

**Free Tier**:
- First 100 products/month free (SerpAPI)
- After that, OpenAI costs apply

---

## 🚀 Advanced Features

### Resume Processing (Future Feature)

Currently, if processing fails:
- You'll need to re-upload
- Already-valued rows in your original file are skipped
- To resume: Re-upload the same file

### Bulk Export (Current)

All valuations include:
- Timestamp of valuation
- Source websites used
- Confidence level (via number of listings found)

### Custom Search Sources (Future)

Currently searches:
- synergysurgical.com
- westcmr.com

Future: Ability to customize search sources

---

## 📞 Support

### Having Issues?

1. **Check Server Logs**: Console shows detailed processing info
2. **Test Single Product**: Use single product tab to verify API connectivity
3. **Verify File Format**: Ensure columns are properly named
4. **Contact**: Open an issue with sample file (remove sensitive data)

### Reporting Issues

Include:
- Sample file (5-10 rows, anonymized)
- Error message (if any)
- Number of rows processed successfully
- Browser and OS information

---

## ✅ Quick Checklist

Before uploading:
- [ ] File has a "Product Name" (or similar) column
- [ ] Product names are descriptive and specific
- [ ] File format is .csv, .xlsx, or .xls
- [ ] Sensitive data removed
- [ ] Tested with 5-10 rows first (recommended)

---

## 🎉 Success!

Your batch valuation is complete when you see:
- ✅ Processing complete! Click below to download.
- Download button appears
- Progress bar shows 100%

Click download and you're done! 🎊

---

**Version**: 1.0.0
**Last Updated**: October 7, 2025
**Status**: Live & Operational 🟢
