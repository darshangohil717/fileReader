const { convertToJSON, convertStream, convertBatch } = require('../src/index');
const fs = require('fs');
const path = require('path');

// Test data directory
const testDir = path.join(__dirname, 'data');
if (!fs.existsSync(testDir)) {
  fs.mkdirSync(testDir, { recursive: true });
}

// Create sample CSV file for testing
function createSampleCSV() {
  const csvPath = path.join(testDir, 'sample.csv');
  const rows = ['Name,Age,City,Email'];
  
  for (let i = 1; i <= 100; i++) {
    rows.push(`User${i},${20 + i},City${i % 10},user${i}@example.com`);
  }
  
  fs.writeFileSync(csvPath, rows.join('\n'));
  console.log(`✓ Created sample CSV: ${csvPath}`);
  return csvPath;
}

// Test 1: Basic CSV to JSON (Batch mode)
async function test1() {
  console.log('\n--- Test 1: Basic CSV to JSON (Batch) ---');
  const csvPath = createSampleCSV();
  
  try {
    const result = await convertBatch(csvPath);
    console.log(`✓ Converted ${result.length} rows`);
    console.log('First row:', result[0]);
    console.log('Last row:', result[result.length - 1]);
  } catch (err) {
    console.error('✗ Error:', err.message);
  }
}

// Test 2: Streaming mode with output file
async function test2() {
  console.log('\n--- Test 2: Streaming Mode ---');
  const csvPath = createSampleCSV();
  const outputPath = path.join(testDir, 'output.json');
  
  try {
    const result = await convertStream(csvPath, outputPath, {
      outputFormat: 'json',
      onProgress: (progress) => {
        if (progress.completed) {
          console.log(`✓ Completed: ${progress.rowsProcessed} rows`);
        }
      }
    });
    
    console.log(`✓ Output saved to: ${result.file}`);
    const outputSize = fs.statSync(outputPath).size;
    console.log(`File size: ${(outputSize / 1024).toFixed(2)} KB`);
  } catch (err) {
    console.error('✗ Error:', err.message);
  }
}

// Test 3: With transform and filter
async function test3() {
  console.log('\n--- Test 3: Transform & Filter ---');
  const csvPath = createSampleCSV();
  
  try {
    const result = await convertBatch(csvPath, {
      filter: (row) => parseInt(row.Age) > 50,
      transform: (row) => ({
        name: row.Name.toUpperCase(),
        age: parseInt(row.Age),
        location: row.City,
        contact: row.Email
      })
    });
    
    console.log(`✓ Filtered to ${result.length} rows (Age > 50)`);
    console.log('Sample transformed row:', result[0]);
  } catch (err) {
    console.error('✗ Error:', err.message);
  }
}

// Test 4: NDJSON output format
async function test4() {
  console.log('\n--- Test 4: NDJSON Format ---');
  const csvPath = createSampleCSV();
  const outputPath = path.join(testDir, 'output.ndjson');
  
  try {
    await convertStream(csvPath, outputPath, {
      outputFormat: 'ndjson'
    });
    
    console.log(`✓ NDJSON output saved to: ${outputPath}`);
    const lines = fs.readFileSync(outputPath, 'utf8').split('\n').filter(Boolean);
    console.log(`Lines written: ${lines.length}`);
    console.log('First line:', JSON.parse(lines[0]));
  } catch (err) {
    console.error('✗ Error:', err.message);
  }
}

// Test 5: Large file simulation
async function test5() {
  console.log('\n--- Test 5: Large File (25K rows) ---');
  const largeCsvPath = path.join(testDir, 'large.csv');
  const rows = ['ID,Name,Value,Status,Timestamp'];
  
  for (let i = 1; i <= 25000; i++) {
    rows.push(`${i},Item${i},${Math.random() * 1000},active,2024-01-01`);
  }
  
  fs.writeFileSync(largeCsvPath, rows.join('\n'));
  console.log(`✓ Created large CSV with 25,000 rows`);
  
  const startTime = Date.now();
  
  try {
    const outputPath = path.join(testDir, 'large_output.json');
    await convertStream(largeCsvPath, outputPath, {
      onProgress: (progress) => {
        if (progress.rowsProcessed % 5000 === 0 || progress.completed) {
          console.log(`Progress: ${progress.rowsProcessed} rows processed`);
        }
      }
    });
    
    const duration = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log(`✓ Completed in ${duration}s`);
    
    const outputSize = fs.statSync(outputPath).size;
    console.log(`Output file size: ${(outputSize / 1024 / 1024).toFixed(2)} MB`);
  } catch (err) {
    console.error('✗ Error:', err.message);
  }
}

// Run all tests
async function runAllTests() {
  console.log('=== File to JSON Converter Tests ===');
  
  await test1();
  await test2();
  await test3();
  await test4();
  await test5();
  
  console.log('\n=== All Tests Completed ===');
}

// Execute tests
runAllTests().catch(console.error);