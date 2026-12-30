const localFiles = new Map<string, string>();

export function cacheLocalJobFile(jobId: string, file: File): string {
  const existing = localFiles.get(jobId);
  if (existing) {
    URL.revokeObjectURL(existing);
  }
  const url = URL.createObjectURL(file);
  localFiles.set(jobId, url);
  return url;
}

export function getLocalJobFileUrl(jobId: string): string | null {
  return localFiles.get(jobId) || null;
}
