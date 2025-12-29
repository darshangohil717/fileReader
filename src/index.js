const fs = require('fs');
const path = require('path');
const { parseCSV } = require('./parsers/csv');
const { parseExcel } = require('./parsers/excel');
const { detectFileType } = require('./utils/detector');
const { estimateRowCount } = require('./utils/memory');
const { isURL, fetchRemoteFile, cleanupTempFile } = require('./utils/remote');

/**
 * Main converter function
 * @param {string|Buffer} input - File path or Buffer
 * @param {Object} options - Configuration options
 * @returns {Promise<Array|void>} JSON data or void for streaming
 */
async function convertToJSON(input, options = {}) {
  let actualInput = input;
  let isTemporary = false;

  // Handle remote files
  if (typeof input === 'string' && isURL(input)) {
    if (options.onProgress) {
      options.onProgress({ stage: 'downloading', url: input });
    }

    const downloaded = await fetchRemoteFile(input, {
      onProgress: options.onProgress
    });
    
    actualInput = downloaded.path;
    isTemporary = downloaded.isTemp;
  }

  try {
    const config = {
      batchSize: options.batchSize || 'auto',
      streaming: options.streaming !== false,
      outputFormat: options.outputFormat || 'json',
      outputFile: options.outputFile || null,
      encoding: options.encoding || 'utf8',
      skipErrors: options.skipErrors || false,
      transform: options.transform || null,
      filter: options.filter || null,
      onProgress: options.onProgress || null,
      sheetName: options.sheetName || null,
      headers: options.headers !== false,
      ...options
    };

    // Detect file type
    const fileType = await detectFileType(actualInput);
    
    // Route to appropriate parser
    let result;
    if (fileType === 'csv') {
      result = await parseCSV(actualInput, config);
    } else if (fileType === 'excel') {
      result = await parseExcel(actualInput, config);
    } else {
      throw new Error(`Unsupported file type: ${fileType}`);
    }

    return result;
  } finally {
    // Cleanup temporary file
    if (isTemporary) {
      cleanupTempFile(actualInput);
    }
  }
}

/**
 * Stream converter - processes data in chunks
 * @param {string} inputPath - Input file path
 * @param {string} outputPath - Output file path
 * @param {Object} options - Configuration options
 */
async function convertStream(inputPath, outputPath, options = {}) {
  return convertToJSON(inputPath, {
    ...options,
    streaming: true,
    outputFile: outputPath
  });
}

/**
 * Batch converter - loads entire file (for small files)
 * @param {string} inputPath - Input file path
 * @param {Object} options - Configuration options
 * @returns {Promise<Array>} JSON data
 */
async function convertBatch(inputPath, options = {}) {
  return convertToJSON(inputPath, {
    ...options,
    streaming: false
  });
}

module.exports = {
  convertToJSON,
  convertStream,
  convertBatch
};