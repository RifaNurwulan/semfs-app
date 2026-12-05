import pytest
from pydantic import ValidationError

from app.schemas import CreateUserRequest, RegisterRequest, SupportRequestIn


def test_create_user_employment_fields_default_and_accept_null():
    base = {"username": "operator1", "email": "operator@example.com", "password": "securepass123"}

    default_user = CreateUserRequest(**base)
    unset_user = CreateUserRequest(**base, employment_status=None, department=None)

    assert default_user.employment_status == "tetap"
    assert default_user.department == "-"
    assert unset_user.employment_status is None
    assert unset_user.department is None


def test_create_user_rejects_unknown_employment_status():
    with pytest.raises(ValidationError):
        CreateUserRequest(
            username="operator1",
            email="operator@example.com",
            password="securepass123",
            employment_status="freelance",
        )


@pytest.mark.parametrize("username", ["ab", "bad username", "x" * 51])
def test_register_rejects_invalid_username(username):
    with pytest.raises(ValidationError):
        RegisterRequest(
            username=username,
            email="operator@example.com",
            password="securepass123",
        )


@pytest.mark.parametrize("password", ["short", "é" * 37])
def test_register_rejects_password_outside_limits(password):
    with pytest.raises(ValidationError):
        RegisterRequest(
            username="operator1",
            email="operator@example.com",
            password=password,
        )


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("name", "  "),
        ("message", "          "),
    ],
)
def test_support_request_rejects_whitespace_only_required_fields(field, value):
    payload = {
        "name": "Pelapor",
        "email": "reporter@example.com",
        "message": "Mohon bantuan untuk masalah perangkat.",
    }
    payload[field] = value

    with pytest.raises(ValidationError):
        SupportRequestIn(**payload)


def test_support_request_trims_name_and_message():
    request = SupportRequestIn(
        name=" Pelapor ",
        email="reporter@example.com",
        message=" Mohon bantuan untuk masalah perangkat. ",
    )

    assert request.name == "Pelapor"
    assert request.message == "Mohon bantuan untuk masalah perangkat."
