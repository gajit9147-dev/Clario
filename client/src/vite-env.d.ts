/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Public, non-secret backend API base URL, e.g. https://example.onrender.com/api/v1 */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
