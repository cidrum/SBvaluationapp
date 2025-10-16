const XLSX = require('xlsx');
const db = require('./database');

console.log('🔄 Starting ValuationDB import...\n');

// Read the Excel file
const workbook = XLSX.readFile('./ValuationDB.xlsx');
const sheet = workbook.Sheets[workbook.SheetNames[0]];
const data = XLSX.utils.sheet_to_json(sheet, { header: 1 });

console.log(`📊 Total rows in Excel: ${data.length}`);

// Find the header row (row 3, index 3)
// Column 7: Item (Catalog/Ref #)
// Column 8: Item Description
// Column 9: Avg Cost

let imported = 0;
let skipped = 0;

// Start from row 6 (index 6) where actual data begins
for (let i = 6; i < data.length; i++) {
    const row = data[i];

    if (!row || row.length < 10) {
        skipped++;
        continue;
    }

    const itemNumber = row[7]; // Column 7: Item
    const description = row[8]; // Column 8: Item Description
    const avgCost = row[9];     // Column 9: Avg Cost

    // Skip if no item number or it's invalid
    if (!itemNumber || itemNumber === null || itemNumber === '') {
        skipped++;
        continue;
    }

    // Clean up item number (remove leading/trailing spaces/dashes)
    const cleanItemNumber = itemNumber.toString().trim();

    // Skip if item number is just dashes or empty
    if (cleanItemNumber === '' || cleanItemNumber.match(/^-+$/)) {
        skipped++;
        continue;
    }

    // Parse avg cost
    let cost = 0;
    if (avgCost !== null && avgCost !== undefined && avgCost !== '') {
        cost = parseFloat(avgCost) || 0;
    }

    // Only import items with a cost > 0
    if (cost > 0) {
        try {
            db.insertValuation.run(
                cleanItemNumber,
                description || null,
                cost
            );
            imported++;

            if (imported % 1000 === 0) {
                console.log(`   ✅ Imported ${imported} items...`);
            }
        } catch (error) {
            console.error(`   ❌ Error importing item ${cleanItemNumber}:`, error.message);
            skipped++;
        }
    } else {
        skipped++;
    }
}

const count = db.getValuationCount.get();

console.log('\n✅ Import complete!');
console.log(`   📦 Items imported: ${imported}`);
console.log(`   ⏭️  Items skipped: ${skipped}`);
console.log(`   💾 Total in database: ${count.count}`);
