"""
Scoped throttles for the email-verification OTP endpoints.

These exist because the global ``anon`` scope (100/hour, per IP) is far too
loose for a 6-digit code that lives for 10 minutes. Two kinds of abuse need
separate limits:

  * **Verify** — brute-forcing the code. The per-OTP attempt ceiling in
    ``EmailVerificationOTP.MAX_ATTEMPTS`` is the primary defence; this throttle
    is the backstop that stops one IP spraying guesses across many accounts.
  * **Request** — mail-bombing an address or hammering the send path. The
    per-user resend cooldown handles the single-address case; this throttle
    bounds a caller cycling through many addresses.

Rates live in ``settings.REST_FRAMEWORK['DEFAULT_THROTTLE_RATES']`` under the
``otp-request`` and ``otp-verify`` scopes. DRF counts them in the cache, which
is Redis in production — ``production.py`` refuses to boot without it — so the
counters are shared across workers there, and per-process LocMem in dev, which
is fine.
"""

from rest_framework.throttling import AnonRateThrottle


class OTPRequestThrottle(AnonRateThrottle):
    scope = "otp-request"


class OTPVerifyThrottle(AnonRateThrottle):
    scope = "otp-verify"