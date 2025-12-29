const https = require('https');
const http = require('http');

/**
 * Send webhook notification
 */
async function sendWebhook(url, data, options = {}) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(data);
    const urlObj = new URL(url);
    const protocol = urlObj.protocol === 'https:' ? https : http;

    const requestOptions = {
      hostname: urlObj.hostname,
      port: urlObj.port || (urlObj.protocol === 'https:' ? 443 : 80),
      path: urlObj.pathname + urlObj.search,
      method: options.method || 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        'User-Agent': 'node-csv2json-cli/2.0',
        ...options.headers
      },
      timeout: options.timeout || 10000
    };

    const req = protocol.request(requestOptions, (res) => {
      let responseData = '';

      res.on('data', (chunk) => {
        responseData += chunk;
      });

      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve({
            success: true,
            statusCode: res.statusCode,
            response: responseData
          });
        } else {
          reject(new Error(`Webhook failed: ${res.statusCode} ${responseData}`));
        }
      });
    });

    req.on('error', (err) => {
      reject(new Error(`Webhook request failed: ${err.message}`));
    });

    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Webhook request timeout'));
    });

    req.write(payload);
    req.end();
  });
}

/**
 * Send webhook with retry logic
 */
async function sendWebhookWithRetry(url, data, options = {}) {
  const maxRetries = options.retries || 3;
  const retryDelay = options.retryDelay || 1000;
  let lastError;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const result = await sendWebhook(url, data, options);
      return result;
    } catch (err) {
      lastError = err;
      
      if (attempt < maxRetries) {
        await new Promise(resolve => setTimeout(resolve, retryDelay * attempt));
      }
    }
  }

  throw new Error(`Webhook failed after ${maxRetries} attempts: ${lastError.message}`);
}

/**
 * Create webhook payload from conversion result
 */
function createWebhookPayload(result, options = {}) {
  const payload = {
    timestamp: new Date().toISOString(),
    event: 'conversion.completed',
    success: result.success || true,
    data: {
      inputFile: result.inputFile || 'unknown',
      outputFile: result.outputFile || result.file,
      rowsProcessed: result.rowsProcessed || 0,
      duration: result.duration || 0,
      fileSize: result.fileSize || 0
    }
  };

  // Add custom data
  if (options.customData) {
    payload.customData = options.customData;
  }

  // Add error details if failed
  if (result.error) {
    payload.success = false;
    payload.error = {
      message: result.error.message,
      code: result.error.code || 'CONVERSION_ERROR'
    };
  }

  return payload;
}

/**
 * Validate webhook URL
 */
function isValidWebhookURL(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

module.exports = {
  sendWebhook,
  sendWebhookWithRetry,
  createWebhookPayload,
  isValidWebhookURL
};