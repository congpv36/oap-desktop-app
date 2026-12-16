/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_USER_MODEL_ID: string
  readonly VITE_BUILD_TARGET: string
  readonly VITE_KEY_DB: string
  readonly VITE_URL_RELEASES: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
