// Runs in a worker thread so a hostile or pathological PDF can never block the API event loop.
// The parent enforces a wall-clock timeout; V8's old-generation heap is capped separately.
import { parentPort, workerData } from 'node:worker_threads';
import { extractTextItems, getDocumentProxy, inspectPages } from 'unpdf';

async function run() {
  const { pdf, maxPages } = workerData;
  const proxy = await getDocumentProxy(pdf);
  // The parent terminates this thread once the result is posted, which frees the document.
  if (proxy.numPages > maxPages) {
    return { status: 'TOO_MANY_PAGES', totalPages: proxy.numPages };
  }
  const extracted = await extractTextItems(proxy);
  // The image scan is a second pass over every page. It only decides digital vs scanned, so it is
  // skipped whenever a text layer exists.
  const hasText = extracted.items.some((pageItems) =>
    pageItems.some((item) => item.str.trim().length > 0),
  );
  const hasImages = hasText
    ? false
    : (await inspectPages(proxy)).pages.some((page) => page.imageCount > 0);
  return {
    status: 'OK',
    totalPages: extracted.totalPages,
    hasImages,
    pages: extracted.items.map((pageItems) =>
      pageItems.map((item) => ({ str: item.str, x: item.x, y: item.y })),
    ),
  };
}

run().then(
  (message) => parentPort.postMessage(message),
  () => parentPort.postMessage({ status: 'PARSE_ERROR' }),
);
