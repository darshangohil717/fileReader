const fs = require('fs');
const path = require('path');
const { promisify } = require('util');

const readFileAsync = promisify(fs.readFile);

/**
 * Detect file type based on extension and magic numbers
 */
async function detectFileType(input) {
  if (typeof input === 'string') {
    // File path
    const ext = path.extname(input).toLowerCase();
    
    // Check by extension first
    if (ext === '.csv') {
      return 'csv';
    } else if (ext === '.xlsx' || ext === '.xls') {
      return 'excel';
    }

    // Fallback to magic number detection
    return await detectByMagicNumber(input);
  } else if (Buffer.isBuffer(input)) {
    // Buffer input
    return detectBufferType(input);
  }

  throw new Error('Input must be a file path or Buffer');
}

/**
 * Detect file type by reading magic numbers (file signature)
 */
async function detectByMagicNumber(filePath) {
  try {
    const buffer = await readFileAsync(filePath);
    return detectBufferType(buffer);
  } catch (err) {
    throw new Error(`Failed to read file: ${err.message}`);
  }
}

/**
 * Detect buffer type by magic numbers
 */
function detectBufferType(buffer) {
  // Check for ZIP signature (Excel .xlsx files are ZIP archives)
  if (buffer[0] === 0x50 && buffer[1] === 0x4B && 
      buffer[2] === 0x03 && buffer[3] === 0x04) {
    return 'excel';
  }

  // Check for old Excel .xls signature
  if (buffer[0] === 0xD0 && buffer[1] === 0xCF && 
      buffer[2] === 0x11 && buffer[3] === 0xE0) {
    return 'excel';
  }

  // Default to CSV for text-based files
  const text = buffer.slice(0, 1024).toString('utf8');
  if (text.includes(',') || text.includes('\t')) {
    return 'csv';
  }

  throw new Error('Unable to detect file type');
}

/**
 * Validate file exists and is readable
 */
function validateFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }

  try {
    fs.accessSync(filePath, fs.constants.R_OK);
  } catch (err) {
    throw new Error(`File is not readable: ${filePath}`);
  }

  const stats = fs.statSync(filePath);
  return {
    size: stats.size,
    sizeInMB: (stats.size / (1024 * 1024)).toFixed(2)
  };
}

module.exports = {
  detectFileType,
  detectByMagicNumber,
  detectBufferType,
  validateFile
};