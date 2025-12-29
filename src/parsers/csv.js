const fs = require('fs');
const { pipeline, Transform } = require('stream');
const { promisify } = require('util');
const { calculateBatchSize } = require('../utils/memory');

const pipelineAsync = promisify(pipeline);

/**
 * Parse CSV line into array
 */
function parseCSVLine(line, delimiter = ',') {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    const nextChar = line[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Transform stream for CSV parsing
 */
class CSVTransform extends Transform {
  constructor(options = {}) {
    super({ objectMode: true });
    this.headers = null;
    this.buffer = '';
    this.rowCount = 0;
    this.delimiter = options.delimiter || ',';
    this.skipErrors = options.skipErrors || false;
    this.transform = options.transform;
    this.filter = options.filter;
    this.onProgress = options.onProgress;
  }

  _transform(chunk, encoding, callback) {
    this.buffer += chunk.toString();
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop(); // Keep incomplete line

    for (const line of lines) {
      if (!line.trim()) continue;

      try {
        const values = parseCSVLine(line, this.delimiter);

        if (!this.headers) {
          this.headers = values;
          continue;
        }

        const obj = {};
        this.headers.forEach((header, i) => {
          obj[header] = values[i] || '';
        });

        // Apply filter
        if (this.filter && !this.filter(obj)) {
          continue;
        }

        // Apply transform
        const transformed = this.transform ? this.transform(obj) : obj;
        
        this.rowCount++;
        this.push(transformed);

        // Progress callback
        if (this.onProgress && this.rowCount % 1000 === 0) {
          this.onProgress({ rowsProcessed: this.rowCount });
        }
      } catch (err) {
        if (!this.skipErrors) {
          return callback(err);
        }
      }
    }

    callback();
  }

  _flush(callback) {
    if (this.buffer.trim()) {
      try {
        const values = parseCSVLine(this.buffer, this.delimiter);
        const obj = {};
        this.headers.forEach((header, i) => {
          obj[header] = values[i] || '';
        });
        
        if (!this.filter || this.filter(obj)) {
          const transformed = this.transform ? this.transform(obj) : obj;
          this.push(transformed);
          this.rowCount++;
        }
      } catch (err) {
        if (!this.skipErrors) {
          return callback(err);
        }
      }
    }

    if (this.onProgress) {
      this.onProgress({ rowsProcessed: this.rowCount, completed: true });
    }

    callback();
  }
}

/**
 * JSON writer stream
 */
class JSONWriter extends Transform {
  constructor(outputFormat = 'json') {
    super({ objectMode: true });
    this.outputFormat = outputFormat;
    this.isFirst = true;
    
    if (outputFormat === 'json') {
      this.push('[');
    }
  }

  _transform(chunk, encoding, callback) {
    if (this.outputFormat === 'json') {
      if (!this.isFirst) {
        this.push(',');
      }
      this.push(JSON.stringify(chunk));
      this.isFirst = false;
    } else if (this.outputFormat === 'ndjson') {
      this.push(JSON.stringify(chunk) + '\n');
    }
    callback();
  }

  _flush(callback) {
    if (this.outputFormat === 'json') {
      this.push(']');
    }
    callback();
  }
}

/**
 * Parse CSV file
 */
async function parseCSV(input, options = {}) {
  const inputPath = typeof input === 'string' ? input : null;
  
  // For streaming mode
  if (options.streaming && options.outputFile) {
    const readStream = inputPath 
      ? fs.createReadStream(inputPath, { encoding: options.encoding })
      : null;

    if (!readStream) {
      throw new Error('Streaming mode requires file path');
    }

    const csvTransform = new CSVTransform({
      delimiter: options.delimiter,
      skipErrors: options.skipErrors,
      transform: options.transform,
      filter: options.filter,
      onProgress: options.onProgress
    });

    const jsonWriter = new JSONWriter(options.outputFormat);
    const writeStream = fs.createWriteStream(options.outputFile);

    await pipelineAsync(
      readStream,
      csvTransform,
      jsonWriter,
      writeStream
    );

    return { success: true, file: options.outputFile };
  }

  // For batch mode (load all into memory)
  return new Promise((resolve, reject) => {
    const results = [];
    const readStream = inputPath
      ? fs.createReadStream(inputPath, { encoding: options.encoding })
      : null;

    if (!readStream) {
      throw new Error('Batch mode requires file path');
    }

    const csvTransform = new CSVTransform({
      delimiter: options.delimiter,
      skipErrors: options.skipErrors,
      transform: options.transform,
      filter: options.filter,
      onProgress: options.onProgress
    });

    csvTransform.on('data', (row) => results.push(row));
    csvTransform.on('end', () => resolve(results));
    csvTransform.on('error', reject);

    readStream.pipe(csvTransform);
  });
}

module.exports = { parseCSV, CSVTransform };