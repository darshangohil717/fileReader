export interface ConversionOptions {
  batchSize?: number | 'auto';
  streaming?: boolean;
  outputFormat?: 'json' | 'ndjson';
  outputFile?: string;
  encoding?: BufferEncoding;
  skipErrors?: boolean;
  transform?: (row: any) => any;
  filter?: (row: any) => boolean;
  onProgress?: (progress: ProgressInfo) => void;
  sheetName?: string;
  headers?: boolean;
  delimiter?: string;
}

export interface ProgressInfo {
  rowsProcessed: number;
  completed?: boolean;
}

export interface ConversionResult {
  success: boolean;
  file: string;
}

export interface MemoryStats {
  process: {
    heapUsed: string;
    heapTotal: string;
    rss: string;
    external: string;
  };
  system: {
    free: string;
    total: string;
    used: string;
    percentUsed: string;
  };
}

export interface FileInfo {
  size: number;
  sizeInMB: string;
}

/**
 * Convert CSV or Excel file to JSON
 */
export function convertToJSON(
  input: string | Buffer,
  options?: ConversionOptions
): Promise<any[] | ConversionResult>;

/**
 * Convert file using streaming mode
 */
export function convertStream(
  inputPath: string,
  outputPath: string,
  options?: ConversionOptions
): Promise<ConversionResult>;

/**
 * Convert file using batch mode (loads all into memory)
 */
export function convertBatch(
  inputPath: string,
  options?: ConversionOptions
): Promise<any[]>;

/**
 * Get sheet names from Excel file
 */
export function getSheetNames(filePath: string): Promise<string[]>;

/**
 * Detect file type
 */
export function detectFileType(input: string | Buffer): Promise<string>;

/**
 * Validate file
 */
export function validateFile(filePath: string): FileInfo;

/**
 * Get memory statistics
 */
export function getMemoryStats(): MemoryStats;

/**
 * Calculate optimal batch size
 */
export function calculateBatchSize(fileSize: number, options?: { estimatedRowSize?: number }): number;

/**
 * Estimate row count in file
 */
export function estimateRowCount(filePath: string): number;