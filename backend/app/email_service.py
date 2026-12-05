import logging
import smtplib
from email.message import EmailMessage

from .config import (
    EMAIL_VERIFICATION_EXPIRE_MINUTES,
    RESET_TOKEN_EXPIRE_MINUTES,
    SMTP_FROM,
    SMTP_HOST,
    SMTP_PASSWORD,
    SMTP_PORT,
    SMTP_STARTTLS,
    SMTP_USER,
    SUPPORT_EMAIL,
)


log = logging.getLogger("uvicorn.error")


def send_reset_email(to_email: str, username: str, link: str) -> None:
    if not SMTP_HOST:
        log.warning("[MODE DEV - SMTP belum diatur] Tautan reset password untuk %s: %s", username, link)
        return

    msg = EmailMessage()
    msg["Subject"] = "Reset password SEMFS"
    msg["From"] = SMTP_FROM
    msg["To"] = to_email
    msg.set_content(
        f"Halo {username},\n\n"
        f"Klik tautan berikut untuk membuat password baru "
        f"(berlaku {RESET_TOKEN_EXPIRE_MINUTES} menit, hanya bisa dipakai sekali):\n\n"
        f"{link}\n\n"
        "Kalau Anda tidak meminta reset password, abaikan email ini. Password Anda tidak berubah.\n"
    )

    try:
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=15) as smtp:
            if SMTP_STARTTLS:
                smtp.starttls()
            if SMTP_USER:
                smtp.login(SMTP_USER, SMTP_PASSWORD)
            smtp.send_message(msg)
        log.info("Email reset password terkirim ke %s", to_email)
    except Exception:

        log.exception("Gagal mengirim email reset password ke %s", to_email)


def send_verification_email(to_email: str, username: str, code: str) -> None:
    if not SMTP_HOST:
        log.warning(
            "[MODE DEV - SMTP belum diatur] Kode OTP verifikasi email untuk %s: %s",
            username,
            code,
        )
        return

    msg = EmailMessage()
    msg["Subject"] = "Kode verifikasi email SEMFS"
    msg["From"] = SMTP_FROM
    msg["To"] = to_email
    msg.set_content(
        f"Halo {username},\n\n"
        f"Kode OTP untuk memverifikasi email Anda adalah: {code}\n\n"
        f"Kode ini berlaku {EMAIL_VERIFICATION_EXPIRE_MINUTES} menit. "
        "Jangan bagikan kode ini kepada siapa pun.\n\n"
        "Kalau Anda tidak mendaftar di SEMFS, abaikan email ini.\n"
    )

    try:
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=15) as smtp:
            if SMTP_STARTTLS:
                smtp.starttls()
            if SMTP_USER:
                smtp.login(SMTP_USER, SMTP_PASSWORD)
            smtp.send_message(msg)
        log.info("Kode OTP verifikasi email terkirim ke %s", to_email)
    except Exception:
        log.exception("Gagal mengirim kode OTP verifikasi email ke %s", to_email)


def send_support_email(name: str, from_email: str, message: str) -> None:
    to = SUPPORT_EMAIL or SMTP_FROM
    if not SMTP_HOST:
        log.warning("[MODE DEV - SMTP belum diatur] Pesan support dari %s <%s>: %s", name, from_email, message)
        return

    msg = EmailMessage()
    msg["Subject"] = "Pesan support SEMFS"
    msg["From"] = SMTP_FROM
    msg["To"] = to
    msg["Reply-To"] = from_email
    msg.set_content(f"Dari: {name} <{from_email}>\n\n{message}\n")
    try:
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=15) as smtp:
            if SMTP_STARTTLS:
                smtp.starttls()
            if SMTP_USER:
                smtp.login(SMTP_USER, SMTP_PASSWORD)
            smtp.send_message(msg)
    except Exception:
        log.exception("Gagal meneruskan pesan support dari %s", from_email)


def send_support_resolved_email(name: str, to_email: str) -> None:
    if not SMTP_HOST:
        log.warning(
            "[MODE DEV - SMTP belum diatur] Konfirmasi penyelesaian support untuk %s <%s>",
            name,
            to_email,
        )
        return

    msg = EmailMessage()
    msg["Subject"] = "Permintaan support Anda telah selesai - SEMF"
    msg["From"] = SMTP_FROM
    msg["To"] = to_email
    msg.set_content(
        f"Halo {name},\n\n"
        "Permintaan support Anda telah ditandai selesai oleh tim SEMF.\n\n"
        "Jika Anda masih memerlukan bantuan, silakan kirim permintaan support baru melalui aplikasi SEMF.\n"
    )
    try:
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=15) as smtp:
            if SMTP_STARTTLS:
                smtp.starttls()
            if SMTP_USER:
                smtp.login(SMTP_USER, SMTP_PASSWORD)
            smtp.send_message(msg)
        log.info("Konfirmasi penyelesaian support terkirim ke %s", to_email)
    except Exception:
        log.exception("Gagal mengirim konfirmasi penyelesaian support ke %s", to_email)
