import { useEffect, useState } from 'react';
import { useDocumentPage } from './queries';

/**
 * Page 1 of a document as an object URL, revoked when no longer shown.
 * `message` explains a failure in words (a text document has no page).
 */
export default function usePageImage(documentId) {
  const page = useDocumentPage(documentId);
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!page.data) {
      setUrl(null);
      return undefined;
    }
    const u = URL.createObjectURL(page.data);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [page.data]);
  const status = page.error?.response?.status;
  const message = page.isError
    ? status === 415
      ? 'This document is text, so there is no page image. Open the original file to read it.'
      : 'The page could not be shown. Open the original file instead.'
    : null;
  return { url, isLoading: page.isLoading, message };
}
