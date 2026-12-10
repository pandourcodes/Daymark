/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  readonly VITE_DAYMARK_GOOGLE_AUTH?: string;
  readonly VITE_DAYMARK_EMAIL_AUTH?: string;
}
interface ImportMeta { readonly env: ImportMetaEnv }
