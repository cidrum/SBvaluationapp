# New Features Guide: Multiple Connections & Scheduling

## Overview
The application now supports:
1. **Multiple Google Sheets Connections** - Connect to multiple spreadsheets using the same service account
2. **Automated Daily Scheduling** - Schedule valuation jobs to run automatically at a specific time each day

## Backend API Reference

### Google Sheets Connections

#### 1. Get All Connections
```
GET /api/sheets-configs
```
Returns all saved Google Sheets connections for the authenticated user.

#### 2. Get Specific Connection
```
GET /api/sheets-config/:id
```
Returns a specific connection by ID.

#### 3. Save New Connection
```
POST /api/sheets-config
Body: {
  "connectionName": "My Inventory Sheet",
  "spreadsheetId": "1Kxo_X28oVQrLbs8WY_XGvdikD3Qgcdt5EFlc4VMOOhw",
  "credentials": "{...service account JSON...}"
}
```
Saves a new Google Sheets connection. The `connectionName` must be unique per user.

#### 4. Delete Connection
```
DELETE /api/sheets-config/:id
```
Deletes a connection by ID.

### Scheduled Jobs

#### 1. Get All Scheduled Jobs
```
GET /api/scheduled-jobs
```
Returns all scheduled jobs for the authenticated user.

#### 2. Get Specific Job
```
GET /api/scheduled-job/:id
```
Returns a specific scheduled job by ID.

#### 3. Create Scheduled Job
```
POST /api/scheduled-job
Body: {
  "sheetConfigId": 1,
  "scheduleTime": "02:00",  // HH:MM format (24-hour)
  "columnMapping": {
    "productName": "Item Number",
    "description": "Description",
    "quantity": "Qty",
    "unitOfMeasure": "UOM"
  },
  "processAllSheets": false,
  "selectedSheets": ["Sheet1"]
}
```
Creates a new scheduled job that runs daily at the specified time.

#### 4. Update Scheduled Job
```
PUT /api/scheduled-job/:id
Body: {
  "scheduleTime": "03:00",
  "columnMapping": {...},
  "processAllSheets": false,
  "selectedSheets": ["Sheet1"],
  "isActive": true
}
```
Updates an existing scheduled job. Set `isActive` to false to pause it.

#### 5. Delete Scheduled Job
```
DELETE /api/scheduled-job/:id
```
Deletes a scheduled job.

## How Scheduling Works

1. **Job Scheduler**: Runs every minute checking for due jobs
2. **Time Calculation**: When you set a schedule time (e.g., "02:00"), the system calculates the next run:
   - If current time is before 2:00 AM today, next run = today at 2:00 AM
   - If current time is after 2:00 AM today, next run = tomorrow at 2:00 AM
3. **Automatic Execution**: When a job's `next_run` time is reached:
   - Job starts processing automatically
   - Progress tracked in `googleSheetsJobs` Map
   - After completion, `next_run` updated to tomorrow at the same time
4. **Job Control**: Set `isActive` to `0` to pause a job without deleting it

## Database Schema

### google_sheets_config
```sql
- id: PRIMARY KEY
- user_id: Foreign key to app_users
- connection_name: Unique name for this connection
- spreadsheet_id: Google Sheets ID
- service_account_credentials: JSON credentials
- created_at, updated_at: Timestamps
UNIQUE(user_id, connection_name)
```

### scheduled_jobs
```sql
- id: PRIMARY KEY
- user_id: Foreign key to app_users
- sheet_config_id: Foreign key to google_sheets_config
- schedule_time: Daily run time (HH:MM format)
- column_mapping: JSON string
- process_all_sheets: Boolean (0 or 1)
- selected_sheets: JSON array of sheet names
- is_active: Boolean (0 or 1)
- last_run: Last execution timestamp
- next_run: Next scheduled execution
- created_at, updated_at: Timestamps
```

## Example Usage

### 1. Add Second Connection
```javascript
// Save a second spreadsheet connection
const response = await fetch('/api/sheets-config', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    connectionName: "Secondary Inventory",
    spreadsheetId: "another-spreadsheet-id-here",
    credentials: JSON.stringify(serviceAccountCredentials)
  })
});

const { config } = await response.json();
console.log('Saved config ID:', config.id);
```

### 2. Schedule Daily Run
```javascript
// Schedule valuation to run every day at 2:00 AM
const response = await fetch('/api/scheduled-job', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    sheetConfigId: config.id,  // From step 1
    scheduleTime: "02:00",
    columnMapping: {
      productName: "Item Number",
      description: "Description",
      quantity: "Qty",
      unitOfMeasure: "UOM",
      valuationColumn: "Valuation"
    },
    processAllSheets: false,
    selectedSheets: ["Inventory"]
  })
});

const { job } = await response.json();
console.log('Scheduled job created:', job);
console.log('Next run:', job.next_run);
```

### 3. List All Connections
```javascript
const response = await fetch('/api/sheets-configs');
const { configs } = await response.json();

configs.forEach(config => {
  console.log(`${config.connection_name} - ${config.spreadsheet_id}`);
});
```

### 4. List All Scheduled Jobs
```javascript
const response = await fetch('/api/scheduled-jobs');
const { jobs } = await response.json();

jobs.forEach(job => {
  console.log(`${job.connection_name} - ${job.schedule_time} - Active: ${job.is_active}`);
  console.log(`  Last run: ${job.last_run || 'Never'}`);
  console.log(`  Next run: ${job.next_run}`);
});
```

## Frontend Integration TODO

To complete the frontend integration, you'll need to:

1. **Add Connection Management UI**:
   - List all connections with edit/delete buttons
   - Form to add new connection (name + spreadsheet ID)
   - Reuse existing credentials from first connection

2. **Add Scheduling UI**:
   - List all scheduled jobs
   - Form to create new schedule (select connection, set time, column mapping)
   - Toggle to enable/disable jobs
   - Display next run time and last run status

3. **Update Existing Flow**:
   - When user connects to sheets, prompt for connection name
   - Show option to "Save as new connection" or "Update existing"
   - Option to "Schedule this as recurring job"

## Notes

- All connections share the same service account credentials for the workspace
- Schedule time is in 24-hour format (00:00 - 23:59)
- Jobs run automatically as long as the server is running
- Job logs are output to console
- Use `isActive=0` to temporarily pause a job
- Delete connection will cascade delete associated scheduled jobs
