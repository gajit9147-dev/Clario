// Runs in a worker thread so a hostile or pathological PDF can never block the API event loop.
// The parent enforces the wall-clock timeout and memory limit and terminates this thread if needed.
import { parentPort, workerData } from 'node:worker_threads';
import { extractTextItems, getDocumentProxy, inspectPages } from 'unpdf';

async function run() {
  const { pdf, maxPages } = workerData;
  const proxy = await getDocumentProxy(pdf);
  // The parent terminates this thread once the result is posted, which frees the document.
  if (proxy.numPages > maxPages) {
    return { status: 'TOO_MANY_PAGES', totalPages: proxy.numPages };
  }
  const inspection = await inspectPages(proxy);
  const extracted = await extractTextItems(proxy);
  return {
    status: 'OK',
    totalPages: extracted.totalPages,
    hasImages: inspection.pages.some((page) => page.imageCount > 0),
    pages: extracted.items.map((pageItems) =>
      pageItems.map((item) => ({ str: item.str, x: item.x, y: item.y })),
    ),
  };
}

run().then(
  (message) => parentPort.postMessage(message),
  () => parentPort.postMessage({ status: 'PARSE_ERROR' }),
);
