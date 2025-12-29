const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');
const { convertToJSON } = require('../index');
const { isURL, fetchRemoteFile, cleanupTempFile } = require('../utils/remote');
const { sendWebhookWithRetry, createWebhookPayload } = require('../utils/webhook');

const MAX_FILES_LIMIT = 3;
const LARGE_FILE_THRESHOLD = 100 * 1024 * 1024; // 100MB

/**
 * Process multiple files with optimizations
 */
async function processMultipleFiles(inputs, outputPath, options = {}) {
  // Validate file limit
  if (inputs.length > MAX_FILES_LIMIT) {
    throw new Error(`Maximum ${MAX_FILES_LIMIT} files allowed. Received ${inputs.length} files.`);
  }

  const startTime = Date.now();
  const results = [];
  const tempFiles = [];

  try {
    // Step 1: Download remote files if needed
    const processedInputs = await Promise.all(
      inputs.map(async (input, index) => {
        if (isURL(input)) {
          if (options.onProgress) {
            options.onProgress({
              stage: 'downloading',
              file: index + 1,
              total: inputs.length,
              url: input
            });
          }

          const downloaded = await fetchRemoteFile(input, {
            onProgress: (progress) => {
              if (options.onProgress) {
                options.onProgress({
                  stage: 'downloading',
                  file: index + 1,
                  total: inputs.length,
                  ...progress
                });
              }
            }
          });

          if (downloaded.isTemp) {
            tempFiles.push(downloaded.path);
          }

          return downloaded.path;
        }
        return input;
      })
    );

    // Step 2: Check file sizes and determine processing strategy
    const fileInfos = processedInputs.map((filePath) => {
      const stats = fs.statSync(filePath);
      return {
        path: filePath,
        size: stats.size,
        isLarge: stats.size > LARGE_FILE_THRESHOLD
      };
    });

    const hasLargeFiles = fileInfos.some(f => f.isLarge);

    // Step 3: Process files based on strategy
    if (options.parallel && !hasLargeFiles) {
      // Parallel processing for small files
      const fileResults = await processFilesInParallel(fileInfos, options);
      results.push(...fileResults);
    } else {
      // Sequential processing for large files or when parallel is disabled
      for (let i = 0; i < fileInfos.length; i++) {
        if (options.onProgress) {
          options.onProgress({
            stage: 'processing',
            file: i + 1,
            total: fileInfos.length,
            path: fileInfos[i].path
          });
        }

        const result = await convertToJSON(fileInfos[i].path, {
          ...options,
          streaming: fileInfos[i].isLarge, // Force streaming for large files
          onProgress: (progress) => {
            if (options.onProgress) {
              options.onProgress({
                stage: 'processing',
                file: i + 1,
                total: fileInfos.length,
                ...progress
              });
            }
          }
        });

        results.push({
          inputFile: inputs[i],
          localPath: fileInfos[i].path,
          data: result,
          size: fileInfos[i].size
        });
      }
    }

    // Step 4: Merge results if requested
    let finalOutput;
    if (options.merge) {
      finalOutput = await mergeResults(results, outputPath, options);
    } else {
      // Save individual files
      finalOutput = await saveIndividualResults(results, outputPath, options);
    }

    const duration = Date.now() - startTime;

    const completionResult = {
      success: true,
      filesProcessed: inputs.length,
      totalRows: results.reduce((sum, r) => sum + (Array.isArray(r.data) ? r.data.length : 0), 0),
      duration,
      outputFile: finalOutput,
      files: results.map(r => ({
        input: r.inputFile,
        size: r.size,
        rows: Array.isArray(r.data) ? r.data.length : 0
      }))
    };

    // Step 5: Send webhook if configured
    if (options.webhook) {
      await sendCompletionWebhook(options.webhook, completionResult, options);
    }

    return completionResult;

  } catch (error) {
    // Send error webhook
    if (options.webhook) {
      await sendCompletionWebhook(options.webhook, {
        success: false,
        error: { message: error.message }
      }, options);
    }
    throw error;
  } finally {
    // Cleanup temporary files
    tempFiles.forEach(cleanupTempFile);
  }
}

/**
 * Process files in parallel
 */
async function processFilesInParallel(fileInfos, options) {
  const promises = fileInfos.map(async (fileInfo) => {
    const result = await convertToJSON(fileInfo.path, options);
    return {
      inputFile: fileInfo.path,
      localPath: fileInfo.path,
      data: result,
      size: fileInfo.size
    };
  });

  return Promise.all(promises);
}

/**
 * Merge multiple results into single file
 */
async function mergeResults(results, outputPath, options) {
  const writeStream = fs.createWriteStream(outputPath);
  
  return new Promise((resolve, reject) => {
    try {
      if (options.outputFormat === 'ndjson') {
        // NDJSON format - just concatenate
        for (const result of results) {
          if (Array.isArray(result.data)) {
            for (const row of result.data) {
              writeStream.write(JSON.stringify(row) + '\n');
            }
          }
        }
        writeStream.end();
        writeStream.on('finish', () => resolve(outputPath));
      } else {
        // JSON array format
        writeStream.write('[');
        let isFirst = true;

        for (const result of results) {
          if (Array.isArray(result.data)) {
            for (const row of result.data) {
              if (!isFirst) writeStream.write(',');
              writeStream.write(JSON.stringify(row));
              isFirst = false;
            }
          }
        }

        writeStream.write(']');
        writeStream.end();
        writeStream.on('finish', () => resolve(outputPath));
      }

      writeStream.on('error', reject);
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Save individual results to separate files
 */
async function saveIndividualResults(results, outputDir, options) {
  // Ensure output directory exists
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const outputFiles = [];

  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    const fileName = `output_${i + 1}.json`;
    const filePath = path.join(outputDir, fileName);

    if (Array.isArray(result.data)) {
      fs.writeFileSync(filePath, JSON.stringify(result.data, null, 2));
    }

    outputFiles.push(filePath);
  }

  return outputFiles;
}

/**
 * Send completion webhook
 */
async function sendCompletionWebhook(webhookUrl, result, options) {
  try {
    const payload = createWebhookPayload(result, {
      customData: options.webhookData
    });

    await sendWebhookWithRetry(webhookUrl, payload, {
      retries: options.webhookRetries || 3,
      timeout: options.webhookTimeout || 10000
    });

    if (options.onProgress) {
      options.onProgress({
        stage: 'webhook',
        success: true
      });
    }
  } catch (err) {
    console.error('Webhook failed:', err.message);
    if (options.onProgress) {
      options.onProgress({
        stage: 'webhook',
        success: false,
        error: err.message
      });
    }
  }
}

/**
 * Process huge file (10M+ rows) with chunking
 */
async function processHugeFile(filePath, outputPath, options = {}) {
  const CHUNK_SIZE = 100000; // Process 100k rows at a time
  
  return convertToJSON(filePath, {
    ...options,
    streaming: true,
    outputFile: outputPath,
    onProgress: (progress) => {
      if (options.onProgress && progress.rowsProcessed % CHUNK_SIZE === 0) {
        // Force garbage collection hint
        if (global.gc) {
          global.gc();
        }
        
        options.onProgress({
          stage: 'processing',
          rowsProcessed: progress.rowsProcessed,
          message: 'Processing huge file in chunks...'
        });
      }
    }
  });
}

module.exports = {
  processMultipleFiles,
  processHugeFile,
  MAX_FILES_LIMIT
};