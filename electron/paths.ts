import path from 'path';

/**
 * Normalizes and resolves an input path to its absolute form.
 */
export function normalizeAndResolve(inputPath: string): string {
  return path.resolve(path.normalize(inputPath));
}

/**
 * Checks if filePath is within rootPath after normalization (prevents path traversal).
 */
export function isWithinRoot(filePath: string, rootPath: string): boolean {
  const resolvedFile = normalizeAndResolve(filePath);
  const resolvedRoot = normalizeAndResolve(rootPath);
  
  if (resolvedFile === resolvedRoot) {
    return true;
  }
  return resolvedFile.startsWith(resolvedRoot + path.sep);
}

/**
 * Checks if the path is within any registered watched project.
 */
export function isWatchedProject(filePath: string, projectPaths: string[]): boolean {
  return projectPaths.some(projectPath => isWithinRoot(filePath, projectPath));
}

/**
 * Removes null bytes and normalizes the path.
 */
export function sanitizePath(inputPath: string): string {
  const noNullBytes = inputPath.replace(/\0/g, '');
  return path.normalize(noNullBytes);
}
