const os = require('os');
const fs = require('fs');

/**
 * Calculate optimal batch size based on available memory
 */
function calculateBatchSize(fileSize, options = {}) {
  const freeMemory = os.freemem();
  const totalMemory = os.totalmem();
  const memoryUsagePercent = 1 - (freeMemory / totalMemory);

  // If memory usage is already high, use smaller batches
  if (memoryUsagePercent > 0.7) {
    return 5000;
  }

  // Estimate row size (average 200 bytes per row)
  const estimatedRowSize = options.estimatedRowSize || 200;
  const availableForProcessing = freeMemory * 0.3; // Use 30% of free memory
  
  const calculatedBatch = Math.floor(availableForProcessing / estimatedRowSize);
  
  // Clamp between 1000 and 50000
  return Math.max(1000, Math.min(50000, calculatedBatch));
}

/**
 * Estimate number of rows in a file
 */
function estimateRowCount(filePath) {
  const stats = fs.statSync(filePath);
  const fileSize = stats.size;
  
  // Read first 100KB to estimate average row size
  const fd = fs.openSync(filePath, 'r');
  const sampleSize = Math.min(100 * 1024, fileSize);
  const buffer = Buffer.alloc(sampleSize);
  fs.readSync(fd, buffer, 0, sampleSize, 0);
  fs.closeSync(fd);
  
  const text = buffer.toString('utf8');
  const lines = text.split('\n').length;
  const avgRowSize = sampleSize / lines;
  
  return Math.floor(fileSize / avgRowSize);
}

/**
 * Check if file should use batch processing
 */
function shouldUseBatchProcessing(filePath, threshold = 10000) {
  try {
    const estimatedRows = estimateRowCount(filePath);
    return estimatedRows > threshold;
  } catch (err) {
    // Default to batch processing if estimation fails
    return true;
  }
}

/**
 * Get memory stats
 */
function getMemoryStats() {
  const used = process.memoryUsage();
  const free = os.freemem();
  const total = os.totalmem();
  
  return {
    process: {
      heapUsed: (used.heapUsed / 1024 / 1024).toFixed(2) + ' MB',
      heapTotal: (used.heapTotal / 1024 / 1024).toFixed(2) + ' MB',
      rss: (used.rss / 1024 / 1024).toFixed(2) + ' MB',
      external: (used.external / 1024 / 1024).toFixed(2) + ' MB'
    },
    system: {
      free: (free / 1024 / 1024).toFixed(2) + ' MB',
      total: (total / 1024 / 1024).toFixed(2) + ' MB',
      used: ((total - free) / 1024 / 1024).toFixed(2) + ' MB',
      percentUsed: (((total - free) / total) * 100).toFixed(2) + '%'
    }
  };
}

/**
 * Monitor memory usage with callback
 */
function monitorMemory(callback, interval = 5000) {
  const intervalId = setInterval(() => {
    const stats = getMemoryStats();
    callback(stats);
    
    // Auto-stop if memory usage is critical
    const used = process.memoryUsage().heapUsed;
    const total = process.memoryUsage().heapTotal;
    if (used / total > 0.9) {
      console.warn('Warning: High memory usage detected');
    }
  }, interval);
  
  return () => clearInterval(intervalId);
}

module.exports = {
  calculateBatchSize,
  estimateRowCount,
  shouldUseBatchProcessing,
  getMemoryStats,
  monitorMemory
};