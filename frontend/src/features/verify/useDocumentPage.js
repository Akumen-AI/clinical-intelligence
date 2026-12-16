import { useEffect, useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { fetchDocumentFileBlob, fetchReviewContext, fetchReviewImageBlob } from '../../api';

/**
 * Everything the viewer needs for one document: where each field was read from
 * (bounding boxes, from each item's context) and the full page image.
 * The server renders page 1 of a document; "Original file" opens the whole file.
 */
export default function useDocumentPage(documentId, items) {
  const contexts = useQueries({
    queries: items.map((item) => ({
      queryKey: ['review', 'context', item.id],
      queryFn: () => fetchReviewContext(item.id),
      staleTime: Infinity,
      retry: 1,
    })),
  });
  const boxes = Object.fromEntries(items.map((item, i) => [item.id, contexts[i]?.data?.bounding_box || null]));

  const firstId = items[0]?.id;
  const page = useQuery({
    queryKey: ['review', 'page', documentId],
    enabled: Boolean(documentId && firstId),
    staleTime: Infinity,
    retry: 1,
    queryFn: async () => {
      try {
        return await fetchReviewImageBlob(firstId, true);
      } catch (error) {
        // Fall back to the stored file when it is itself an image.
        const blob = await fetchDocumentFileBlob(documentId);
        if (blob?.type?.startsWith('image/')) return blob;
        throw error;
      }
    },
  });

  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!page.data) {
      setUrl(null);
      return undefined;
    }
    const objectUrl = URL.createObjectURL(page.data);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [page.data]);

  return {
    boxes,
    imageUrl: url,
    imageLoading: page.isLoading,
    imageError: page.isError ? 'The page could not be rendered. Open the original file instead.' : null,
  };
}
