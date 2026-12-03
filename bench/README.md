# Benchmarks

Run `npm run build` first, then:

- `node bench/pdf.bench.mjs` times the PDF worker (spawn, parse, text extraction) on synthetic 1, 5 and 20 page text PDFs.
- `node bench/limiter.bench.mjs` times the rate limiter when its client map is full and new clients keep arriving.

Numbers depend on the machine. Compare runs from the same machine only.
