import fs from 'node:fs';
import path from 'node:path';
import { KnowledgeValidationError } from './knowledge.schema.js';
import { createKnowledgeServiceFromData, type KnowledgeService } from './knowledge.service.js';

function readJsonFilesInSubdir(baseDir: string, subdir: string): unknown[] {
  const dirPath = path.join(baseDir, subdir);
  if (!fs.existsSync(dirPath)) {
    throw new KnowledgeValidationError(`Knowledge directory not found: ${dirPath}`);
  }

  const entries = fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .sort((a, b) => a.name.localeCompare(b.name));

  const items: unknown[] = [];
  for (const entry of entries) {
    const filePath = path.join(dirPath, entry.name);
    const rawContent = fs.readFileSync(filePath, 'utf8').trim();
    if (rawContent.length === 0) {
      throw new KnowledgeValidationError(`Knowledge seed file is empty: ${filePath}`);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawContent) as unknown;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid JSON';
      throw new KnowledgeValidationError(`Malformed JSON in knowledge file ${filePath}: ${msg}`);
    }

    if (!Array.isArray(parsed)) {
      throw new KnowledgeValidationError(
        `Knowledge seed file must contain a JSON array: ${filePath}`,
      );
    }

    items.push(...(parsed as unknown[]));
  }

  return items;
}

export function loadKnowledgeServiceFromDirectory(knowledgeDir: string): KnowledgeService {
  const concepts = readJsonFilesInSubdir(knowledgeDir, 'concepts');
  const chunks = readJsonFilesInSubdir(knowledgeDir, 'explanations');
  const sources = readJsonFilesInSubdir(knowledgeDir, 'sources');

  return createKnowledgeServiceFromData({
    concepts,
    chunks,
    sources,
  });
}
