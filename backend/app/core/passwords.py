"""Password policy and temporary-password generation."""
import secrets
import string

MIN_LENGTH = 12
# Small deny-list of the most common passwords/patterns (full breach lists belong in a
# dedicated service; this catches the obvious ones).
_COMMON = {
    "password", "password1", "password123", "123456789012", "qwertyuiopas", "letmein12345",
    "welcome12345", "changeme1234", "admin1234567", "hospital1234", "iloveyou1234",
}


class PasswordPolicyError(ValueError):
    pass


def validate_password(password: str, email: str = "") -> None:
    if len(password or "") < MIN_LENGTH:
        raise PasswordPolicyError(f"Password must be at least {MIN_LENGTH} characters.")
    lowered = password.lower()
    if lowered in _COMMON:
        raise PasswordPolicyError("Password is too common.")
    local = (email or "").split("@")[0].lower()
    if local and len(local) >= 3 and local in lowered:
        raise PasswordPolicyError("Password must not contain your email name.")
    if len(set(password)) < 5:
        raise PasswordPolicyError("Password is too repetitive.")


def generate_temporary_password(length: int = 16) -> str:
    alphabet = string.ascii_letters + string.digits + "!@#$%^&*-_"
    while True:
        candidate = "".join(secrets.choice(alphabet) for _ in range(length))
        try:
            validate_password(candidate)
            return candidate
        except PasswordPolicyError:
            continue
