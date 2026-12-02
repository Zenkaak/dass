-- Add email OTP as a required second factor for buyer sign-in.
ALTER TABLE public.auth_otp_challenges
  DROP CONSTRAINT IF EXISTS auth_otp_challenges_purpose_check;
ALTER TABLE public.auth_otp_challenges
  ADD CONSTRAINT auth_otp_challenges_purpose_check
  CHECK (purpose IN ('signup','password_reset','login'));
CREATE INDEX IF NOT EXISTS auth_otp_email_login_idx
  ON public.auth_otp_challenges(phone,purpose,created_at DESC);
