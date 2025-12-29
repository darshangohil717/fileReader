const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream');
const { promisify } = require('util');

const pipelineAsync = promisify(pipeline);

/**
 * Check if input is a URL
 */
function isURL(input) {
  if (typeof input !== 'string') return false;
  return input.startsWith('http://') || 
         input.startsWith('https://') || 
         input.startsWith('ftp://') ||
         input.startsWith('s3://');
}

/**
 * Download file from URL to temporary location
 */
async function downloadFile(url, options = {}) {
  return new Promise((resolve, reject) => {
    const protocol = url.startsWith('https') ? https : http;
    const tempDir = options.tempDir || path.join(process.cwd(), '.tmp');
    
    // Create temp directory if not exists
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const fileName = path.basename(url.split('?')[0]) || `download_${Date.now()}`;
    const tempPath = path.join(tempDir, fileName);

    const fileStream = fs.createWriteStream(tempPath);
    
    const requestOptions = {
      headers: options.headers || {}
    };

    protocol.get(url, requestOptions, (response) => {
      if (response.statusCode === 301 || response.statusCode === 302) {
        // Handle redirects
        return downloadFile(response.headers.location, options)
          .then(resolve)
          .catch(reject);
      }

      if (response.statusCode !== 200) {
        reject(new Error(`Failed to download: ${response.statusCode} ${response.statusMessage}`));
        return;
      }

      const totalSize = parseInt(response.headers['content-length'] || '0', 10);
      let downloadedSize = 0;

      response.on('data', (chunk) => {
        downloadedSize += chunk.length;
        if (options.onProgress && totalSize > 0) {
          options.onProgress({
            downloaded: downloadedSize,
            total: totalSize,
            percentage: ((downloadedSize / totalSize) * 100).toFixed(2)
          });
        }
      });

      response.pipe(fileStream);

      fileStream.on('finish', () => {
        fileStream.close();
        resolve({
          path: tempPath,
          size: downloadedSize,
          isTemp: true
        });
      });
    }).on('error', (err) => {
      fs.unlink(tempPath, () => {});
      reject(new Error(`Download failed: ${err.message}`));
    });

    fileStream.on('error', (err) => {
      fs.unlink(tempPath, () => {});
      reject(new Error(`File write failed: ${err.message}`));
    });
  });
}

/**
 * Download file with streaming (for very large files)
 */
async function streamDownload(url, outputPath, options = {}) {
  return new Promise((resolve, reject) => {
    const protocol = url.startsWith('https') ? https : http;
    const writeStream = fs.createWriteStream(outputPath);

    protocol.get(url, (response) => {
      if (response.statusCode !== 200) {
        reject(new Error(`Failed to download: ${response.statusCode}`));
        return;
      }

      const totalSize = parseInt(response.headers['content-length'] || '0', 10);
      let downloadedSize = 0;

      response.on('data', (chunk) => {
        downloadedSize += chunk.length;
        if (options.onProgress && totalSize > 0) {
          options.onProgress({
            downloaded: downloadedSize,
            total: totalSize,
            percentage: ((downloadedSize / totalSize) * 100).toFixed(2)
          });
        }
      });

      pipelineAsync(response, writeStream)
        .then(() => resolve({ path: outputPath, size: downloadedSize }))
        .catch(reject);
    }).on('error', reject);
  });
}

/**
 * Handle S3 URLs (basic implementation)
 */
async function downloadFromS3(s3Url, options = {}) {
  // Parse S3 URL: s3://bucket-name/path/to/file
  const match = s3Url.match(/^s3:\/\/([^\/]+)\/(.+)$/);
  if (!match) {
    throw new Error('Invalid S3 URL format. Expected: s3://bucket/path/to/file');
  }

  const [, bucket, key] = match;
  
  // Convert to HTTPS URL (public buckets)
  const httpsUrl = `https://${bucket}.s3.amazonaws.com/${key}`;
  
  return downloadFile(httpsUrl, {
    ...options,
    headers: {
      ...options.headers,
      ...(options.aws?.accessKeyId && {
        'Authorization': `AWS ${options.aws.accessKeyId}:${options.aws.secretAccessKey}`
      })
    }
  });
}

/**
 * Main function to handle remote files
 */
async function fetchRemoteFile(url, options = {}) {
  if (!isURL(url)) {
    throw new Error('Invalid URL provided');
  }

  if (url.startsWith('s3://')) {
    return downloadFromS3(url, options);
  }

  return downloadFile(url, options);
}

/**
 * Cleanup temporary files
 */
function cleanupTempFile(filePath) {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (err) {
    console.warn(`Failed to cleanup temp file: ${err.message}`);
  }
}

module.exports = {
  isURL,
  fetchRemoteFile,
  downloadFile,
  streamDownload,
  downloadFromS3,
  cleanupTempFile
};