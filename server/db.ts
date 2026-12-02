import { neon } from '@neondatabase/serverless';

const env = (key: string) => (process.env[key] || '').trim();

let warnedMock = false;

export function getDatabaseUrl(): string {
  return env('POSTGRES_URL') || env('DATABASE_URL') || env('NEON_DATABASE_URL');
}

export function hasDatabaseConfig(): boolean {
  return Boolean(getDatabaseUrl());
}

export function getDb(): any {
  const url = getDatabaseUrl();
  if (url) {
    return neon(url);
  }
  if (!warnedMock) {
    warnedMock = true;
    console.warn('[AI Studio] Database not connected — mock active. Set DATABASE_URL or POSTGRES_URL to connect PostgreSQL.');
  }
  return async () => [];
}

let runtimeSchemaPromise: Promise<void> | null = null;

export function ensureRuntimeSchema(sql: any): Promise<void> {
  if (!hasDatabaseConfig()) return Promise.resolve();
  if (!runtimeSchemaPromise) {
    runtimeSchemaPromise = (async () => {
      await sql`ALTER TABLE public.sites ADD COLUMN IF NOT EXISTS cash_on_delivery_enabled boolean NOT NULL DEFAULT false`;
      await sql`CREATE TABLE IF NOT EXISTS public.ai_cart_shares (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        token_hash text NOT NULL UNIQUE,
        cart jsonb NOT NULL,
        expires_at timestamptz NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )`;
      await sql`CREATE INDEX IF NOT EXISTS ai_cart_shares_expiry_idx ON public.ai_cart_shares (expires_at)`;
      await sql`CREATE TABLE IF NOT EXISTS public.ai_conversations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
        assistant_key text NOT NULL CHECK (assistant_key IN ('dasbot','jack','seller')),
        messages jsonb NOT NULL DEFAULT '[]'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`;
      await sql`CREATE INDEX IF NOT EXISTS ai_conversations_user_recent_idx ON public.ai_conversations (user_id, tenant_id, assistant_key, updated_at DESC)`;
      await sql`CREATE TABLE IF NOT EXISTS public.ai_pending_actions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
        token_hash text NOT NULL UNIQUE,
        action_type text NOT NULL CHECK (action_type IN ('set_stock','set_price')),
        payload jsonb NOT NULL,
        expires_at timestamptz NOT NULL,
        confirmed_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      )`;
      await sql`CREATE INDEX IF NOT EXISTS ai_pending_actions_expiry_idx ON public.ai_pending_actions (expires_at)`;
      await sql`ALTER TABLE public.sites ADD COLUMN IF NOT EXISTS cash_on_pickup_enabled boolean NOT NULL DEFAULT false`;
      await sql`CREATE TABLE IF NOT EXISTS public.tenant_email_configs (tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,encrypted_config jsonb NOT NULL,from_email text NOT NULL,reply_to_email text NOT NULL,notification_email text,enabled boolean NOT NULL DEFAULT true,updated_at timestamptz NOT NULL DEFAULT now())`;
      await sql`ALTER TABLE public.tenant_email_configs ADD COLUMN IF NOT EXISTS notification_email text`;
      await sql`CREATE INDEX IF NOT EXISTS products_tenant_active_created_idx ON public.products (tenant_id, is_active, created_at DESC, id DESC)`;
      await sql`CREATE INDEX IF NOT EXISTS products_tenant_created_idx ON public.products (tenant_id, created_at DESC, id DESC)`;
      await sql`CREATE INDEX IF NOT EXISTS products_tenant_sku_idx ON public.products (tenant_id, sku) WHERE sku IS NOT NULL`;
      await sql`CREATE INDEX IF NOT EXISTS products_tenant_lower_name_idx ON public.products (tenant_id, lower(btrim(name)))`;
      try {
        await sql`CREATE EXTENSION IF NOT EXISTS pg_trgm`;
        await sql`CREATE INDEX IF NOT EXISTS products_search_trgm_idx ON public.products USING gin ((name || ' ' || COALESCE(sku, '') || ' ' || COALESCE(metadata->>'category', '') || ' ' || COALESCE(metadata->>'parent_category', '')) gin_trgm_ops)`;
      } catch {
        // Ignore extension privilege limits on managed roles
      }
    })().catch((err) => {
      runtimeSchemaPromise = null;
      throw err;
    });
  }
  return runtimeSchemaPromise;
}
