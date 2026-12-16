/**
 * The checks the server makes on every upload (backend app/utils/validators.py), repeated here
 * so a person learns about a wrong file before sending it. The server stays the authority:
 * it also checks the real file type and that the file can be read.
 */
export const ACCEPTED_EXTENSIONS = ['pdf', 'png', 'jpg', 'jpeg', 'tiff', 'tif'];
export const SERVER_EXTENSIONS = new Set(['pdf', 'png', 'jpg', 'jpeg', 'tiff']);
export const MAX_UPLOAD_MB = Number(import.meta.env.VITE_MAX_UPLOAD_MB || 20);
export const ACCEPT_ATTRIBUTE = '.pdf,.png,.jpg,.jpeg,.tiff,application/pdf,image/png,image/jpeg,image/tiff';

const extensionOf = (name = '') => (name.includes('.') ? name.split('.').pop().toLowerCase() : '');

/** Why this file will be refused, in plain words, or null if it looks acceptable. */
export const problemWith = (file) => {
  const ext = extensionOf(file?.name);
  if (!file?.size) return 'The file is empty.';
  if (!SERVER_EXTENSIONS.has(ext)) {
    return ext === 'tif'
      ? 'Rename .tif files to .tiff before uploading.'
      : `${ext ? `.${ext} files` : 'Files without an extension'} cannot be processed. Use PDF, PNG, JPG or TIFF.`;
  }
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) return `Larger than the ${MAX_UPLOAD_MB} MB limit.`;
  return null;
};

export const formatSize = (bytes = 0) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};
