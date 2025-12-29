#!/usr/bin/env node

const { convertToJSON, convertStream } = require('../src/index');
const { processMultipleFiles } = require('../src/processors/multifile');
const path = require('path');
const fs = require('fs');

// Parse command line arguments
function parseArgs() {
  const args = process.argv.slice(2);
  const options = {
    input: [],
    output: null,
    format: 'json',
    streaming: true,
    parallel: false,
    merge: false,
    webhook: null,
    filter: null,
    transform: null,
    sheet: null,
    delimiter: ',',
    help: false,
    version: false
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    switch (arg) {
      case '-h':
      case '--help':
        options.help = true;
        break;
      case '-v':
      case '--version':
        options.version = true;
        break;
      case '-o':
      case '--output':
        options.output = args[++i];
        break;
      case '-f':
      case '--format':
        options.format = args[++i];
        break;
      case '--no-stream':
        options.streaming = false;
        break;
      case '-p':
      case '--parallel':
        options.parallel = true;
        break;
      case '-m':
      case '--merge':
        options.merge = true;
        break;
      case '--webhook':
        options.webhook = args[++i];
        break;
      case '--filter':
        options.filter = args[++i];
        break;
      case '--transform':
        options.transform = args[++i];
        break;
      case '--sheet':
        options.sheet = args[++i];
        break;
      case '--delimiter':
        options.delimiter = args[++i];
        break;
      default:
        if (!arg.startsWith('-')) {
          options.input.push(arg);
        }
        break;
    }
  }

  return options;
}

// Show help
function showHelp() {
  console.log(`
CSV2JSON CLI - File to JSON Converter v2.0

USAGE:
  csv2json <input> [options]
  file2json <input> [options]

OPTIONS:
  -o, --output <path>      Output file or directory path
  -f, --format <format>    Output format: json, ndjson (default: json)
  --no-stream              Disable streaming (load all to memory)
  -p, --parallel           Process multiple files in parallel
  -m, --merge              Merge multiple files into single output
  --webhook <url>          Webhook URL for completion notification
  --filter <expression>    Filter expression (e.g., "age>18")
  --transform <expression> Transform expression
  --sheet <name>           Excel sheet name to process
  --delimiter <char>       CSV delimiter (default: ,)
  -h, --help               Show this help
  -v, --version            Show version

EXAMPLES:
  # Convert CSV to JSON
  csv2json data.csv -o output.json

  # Convert with streaming
  csv2json large.csv -o output.json

  # Convert remote file
  csv2json https://example.com/data.csv -o output.json

  # Convert multiple files (max 3)
  csv2json file1.csv file2.xlsx file3.csv -o merged.json --merge

  # Convert with webhook notification
  csv2json data.csv -o output.json --webhook https://api.example.com/notify

  # Convert Excel sheet
  csv2json report.xlsx --sheet "Sales Data" -o output.json

  # Convert with filter
  csv2json users.csv -o adults.json --filter "age>18"

  # Convert to NDJSON
  csv2json data.csv -o output.ndjson -f ndjson

  # Process huge file (10M+ rows)
  csv2json huge.csv -o output.json --no-stream=false
`);
}

// Show version
function showVersion() {
  const pkg = require('../package.json');
  console.log(`v${pkg.version}`);
}

// Create progress bar
function createProgressBar(total) {
  const barLength = 40;
  return (current) => {
    const percentage = Math.floor((current / total) * 100);
    const filled = Math.floor((current / total) * barLength);
    const empty = barLength - filled;
    const bar = '█'.repeat(filled) + '░'.repeat(empty);
    process.stdout.write(`\r[${bar}] ${percentage}% (${current}/${total})`);
    if (current >= total) {
      process.stdout.write('\n');
    }
  };
}

// Main execution
async function main() {
  const options = parseArgs();

  if (options.help) {
    showHelp();
    process.exit(0);
  }

  if (options.version) {
    showVersion();
    process.exit(0);
  }

  if (options.input.length === 0) {
    console.error('Error: No input file specified');
    console.log('Use --help for usage information');
    process.exit(1);
  }

  if (!options.output) {
    console.error('Error: No output file specified (use -o or --output)');
    process.exit(1);
  }

  try {
    console.log('CSV2JSON CLI - File to JSON Converter v2.0');
    console.log('============================================\n');

    const startTime = Date.now();

    // Multi-file processing
    if (options.input.length > 1) {
      console.log(`Processing ${options.input.length} files...`);
      
      const result = await processMultipleFiles(options.input, options.output, {
        outputFormat: options.format,
        parallel: options.parallel,
        merge: options.merge,
        webhook: options.webhook,
        sheetName: options.sheet,
        delimiter: options.delimiter,
        onProgress: (progress) => {
          if (progress.stage === 'downloading') {
            console.log(`Downloading file ${progress.file}/${progress.total}...`);
          } else if (progress.stage === 'processing') {
            console.log(`Processing file ${progress.file}/${progress.total}...`);
            if (progress.rowsProcessed) {
              console.log(`  Rows processed: ${progress.rowsProcessed}`);
            }
          } else if (progress.stage === 'webhook') {
            console.log(`Sending webhook notification...`);
          }
        }
      });

      const duration = ((Date.now() - startTime) / 1000).toFixed(2);
      console.log(`\n✓ Success!`);
      console.log(`  Files processed: ${result.filesProcessed}`);
      console.log(`  Total rows: ${result.totalRows}`);
      console.log(`  Duration: ${duration}s`);
      console.log(`  Output: ${result.outputFile}`);

    } else {
      // Single file processing
      const inputFile = options.input[0];
      console.log(`Input: ${inputFile}`);
      console.log(`Output: ${options.output}`);
      console.log(`Format: ${options.format}`);
      console.log();

      let totalRows = 0;
      const updateProgress = createProgressBar(100);

      const conversionOptions = {
        outputFile: options.output,
        outputFormat: options.format,
        streaming: options.streaming,
        sheetName: options.sheet,
        delimiter: options.delimiter,
        onProgress: (progress) => {
          if (progress.rowsProcessed) {
            totalRows = progress.rowsProcessed;
            if (progress.rowsProcessed % 1000 === 0) {
              console.log(`Processed: ${progress.rowsProcessed} rows`);
            }
          }
        }
      };

      // Apply filter if specified
      if (options.filter) {
        try {
          conversionOptions.filter = new Function('row', `return ${options.filter}`);
        } catch (err) {
          console.error(`Invalid filter expression: ${err.message}`);
          process.exit(1);
        }
      }

      // Apply transform if specified
      if (options.transform) {
        try {
          conversionOptions.transform = new Function('row', `return ${options.transform}`);
        } catch (err) {
          console.error(`Invalid transform expression: ${err.message}`);
          process.exit(1);
        }
      }

      const result = await convertToJSON(inputFile, conversionOptions);

      const duration = ((Date.now() - startTime) / 1000).toFixed(2);
      
      console.log(`\n✓ Conversion completed!`);
      console.log(`  Rows processed: ${totalRows}`);
      console.log(`  Duration: ${duration}s`);
      console.log(`  Output: ${options.output}`);

      // Send webhook if specified
      if (options.webhook) {
        console.log(`\nSending webhook to: ${options.webhook}`);
        const { sendWebhookWithRetry, createWebhookPayload } = require('../src/utils/webhook');
        
        try {
          await sendWebhookWithRetry(options.webhook, createWebhookPayload({
            success: true,
            inputFile: inputFile,
            outputFile: options.output,
            rowsProcessed: totalRows,
            duration: parseFloat(duration) * 1000
          }));
          console.log('✓ Webhook sent successfully');
        } catch (err) {
          console.error(`✗ Webhook failed: ${err.message}`);
        }
      }
    }

    process.exit(0);

  } catch (err) {
    console.error(`\n✗ Error: ${err.message}`);
    process.exit(1);
  }
}

// Run CLI
main();