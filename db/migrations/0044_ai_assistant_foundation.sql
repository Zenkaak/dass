-- DASMARKET AI foundation configuration.
-- Conversation persistence and action audit are intentionally deferred until
-- the chat UI, consent and retention controls are implemented.
CREATE TABLE IF NOT EXISTS public.ai_assistant_settings (
  assistant_key text PRIMARY KEY CHECK (assistant_key IN ('dasbot','jack','seller')),
  enabled boolean NOT NULL DEFAULT true,
  model_override text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.ai_assistant_settings (assistant_key, enabled)
VALUES ('dasbot', true), ('jack', true), ('seller', true)
ON CONFLICT (assistant_key) DO NOTHING;
