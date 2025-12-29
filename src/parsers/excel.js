const fs = require('fs');
const ExcelJS = require('exceljs');

/**
 * Parse Excel file with streaming
 */
async function parseExcel(input, options = {}) {
  const inputPath = typeof input === 'string' ? input : null;
  
  if (!inputPath) {
    throw new Error('Excel parsing requires file path');
  }

  const workbook = new ExcelJS.Workbook();
  const results = [];
  let headers = null;
  let rowCount = 0;

  // For streaming mode with output file
  if (options.streaming && options.outputFile) {
    const writeStream = fs.createWriteStream(options.outputFile);
    
    if (options.outputFormat === 'json') {
      writeStream.write('[');
    }

    let isFirst = true;

    return new Promise(async (resolve, reject) => {
      try {
        const worksheetReader = workbook.xlsx.createInputStream(fs.createReadStream(inputPath));
        
        worksheetReader.on('worksheet', (worksheet) => {
          // Skip if specific sheet requested and this isn't it
          if (options.sheetName && worksheet.name !== options.sheetName) {
            return;
          }

          worksheet.on('row', (row) => {
            if (!headers) {
              headers = row.values.slice(1); // Remove first empty element
              return;
            }

            const obj = {};
            headers.forEach((header, i) => {
              obj[header] = row.values[i + 1] || '';
            });

            // Apply filter
            if (options.filter && !options.filter(obj)) {
              return;
            }

            // Apply transform
            const transformed = options.transform ? options.transform(obj) : obj;

            // Write to output
            if (options.outputFormat === 'json') {
              if (!isFirst) writeStream.write(',');
              writeStream.write(JSON.stringify(transformed));
              isFirst = false;
            } else if (options.outputFormat === 'ndjson') {
              writeStream.write(JSON.stringify(transformed) + '\n');
            }

            rowCount++;

            // Progress callback
            if (options.onProgress && rowCount % 1000 === 0) {
              options.onProgress({ rowsProcessed: rowCount });
            }
          });
        });

        worksheetReader.on('end', () => {
          if (options.outputFormat === 'json') {
            writeStream.write(']');
          }
          writeStream.end();
          
          if (options.onProgress) {
            options.onProgress({ rowsProcessed: rowCount, completed: true });
          }
          
          resolve({ success: true, file: options.outputFile });
        });

        worksheetReader.on('error', reject);
      } catch (err) {
        reject(err);
      }
    });
  }

  // For batch mode (load all into memory)
  try {
    await workbook.xlsx.readFile(inputPath);
    
    let worksheet;
    if (options.sheetName) {
      worksheet = workbook.getWorksheet(options.sheetName);
      if (!worksheet) {
        throw new Error(`Sheet "${options.sheetName}" not found`);
      }
    } else {
      worksheet = workbook.worksheets[0]; // Get first sheet
    }

    worksheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1 && options.headers !== false) {
        headers = row.values.slice(1); // Remove first empty element
        return;
      }

      const obj = {};
      headers.forEach((header, i) => {
        obj[header] = row.values[i + 1] || '';
      });

      // Apply filter
      if (options.filter && !options.filter(obj)) {
        return;
      }

      // Apply transform
      const transformed = options.transform ? options.transform(obj) : obj;
      results.push(transformed);

      rowCount++;

      // Progress callback
      if (options.onProgress && rowCount % 1000 === 0) {
        options.onProgress({ rowsProcessed: rowCount });
      }
    });

    if (options.onProgress) {
      options.onProgress({ rowsProcessed: rowCount, completed: true });
    }

    return results;
  } catch (err) {
    throw new Error(`Failed to parse Excel file: ${err.message}`);
  }
}

/**
 * Get sheet names from Excel file
 */
async function getSheetNames(filePath) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);
  return workbook.worksheets.map(ws => ws.name);
}

module.exports = { parseExcel, getSheetNames };