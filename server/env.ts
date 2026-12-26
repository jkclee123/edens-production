import type { R2Bucket } from "@cloudflare/workers-types";
export interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  EVENTS: DurableObjectNamespace;
  BETTER_AUTH_URL: string;
  BETTER_AUTH_SECRET: string;
  AUTH_GOOGLE_ID: string;
  AUTH_GOOGLE_SECRET: string;
  WEB_PUSH_SUBJECT: string;
  WEB_PUSH_PUBLIC_KEY: string;
  WEB_PUSH_PRIVATE_KEY: string;
}
