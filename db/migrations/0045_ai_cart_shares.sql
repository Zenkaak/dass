-- Secure, expiring share links for DASMARKET carts.
CREATE TABLE IF NOT EXISTS public.ai_cart_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  cart jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_cart_shares_expiry_idx ON public.ai_cart_shares (expires_at);
