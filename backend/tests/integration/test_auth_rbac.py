import pytest

from app.models import Role
from tests.conftest import PASSWORD, login, make_user


def test_login_me_refresh_logout(client):
    make_user("a@test.io", Role.admin)
    r = client.post("/api/v1/auth/login", json={"email": "A@test.io", "password": PASSWORD})
    assert r.status_code == 200
    body = r.json()
    assert body["user"]["role"] == "admin" and body["expires_in"] == 900
    cookie = r.headers["set-cookie"]
    assert "HttpOnly" in cookie and "SameSite=strict" in cookie and "Path=/api/v1/auth" in cookie
    h = {"Authorization": f"Bearer {body['access_token']}"}
    assert client.get("/api/v1/auth/me", headers=h).json()["email"] == "a@test.io"

    r2 = client.post("/api/v1/auth/refresh")
    assert r2.status_code == 200
    h2 = {"Authorization": f"Bearer {r2.json()['access_token']}"}

    assert client.post("/api/v1/auth/logout", headers=h2).status_code == 204
    # every token of that user is revoked
    assert client.get("/api/v1/auth/me", headers=h).status_code == 401
    assert client.get("/api/v1/auth/me", headers=h2).status_code == 401
    client.cookies.clear()
    assert client.post("/api/v1/auth/refresh").status_code == 401


@pytest.mark.parametrize("email,password", [("a@test.io", "wrong-password"), ("nobody@test.io", PASSWORD)])
def test_login_failures_are_uniform(client, email, password):
    make_user("a@test.io", Role.admin)
    r = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 401
    assert r.json() == {"error": {"code": "unauthorized", "message": "Invalid email or password"}}


def test_inactive_user_cannot_login(client):
    make_user("off@test.io", Role.viewer, active=False)
    assert client.post("/api/v1/auth/login", json={"email": "off@test.io", "password": PASSWORD}).status_code == 401


def test_login_rate_limited(app, client):
    from app.core.ratelimit import RateLimiter

    app.state.login_limiter = RateLimiter(3)
    codes = [
        client.post("/api/v1/auth/login", json={"email": "x@test.io", "password": "nope"}).status_code for _ in range(5)
    ]
    assert codes[:3] == [401, 401, 401] and codes[3:] == [429, 429]


def test_bad_tokens_rejected(client):
    for h in ({}, {"Authorization": "Bearer garbage"}, {"Authorization": "Basic Zm9vOmJhcg=="}):
        assert client.get("/api/v1/nodes", headers=h).status_code == 401


ROUTES = [
    ("GET", "/api/v1/nodes", None, "viewer"),
    ("GET", "/api/v1/alerts", None, "viewer"),
    ("GET", "/api/v1/geofences", None, "viewer"),
    ("POST", "/api/v1/geofences/validate", {"name": "x", "inner_ring": [[0, 0], [0, 0.001], [0.001, 0]]}, "operator"),
    ("POST", "/api/v1/alerts/999/ack", None, "operator"),
    ("GET", "/api/v1/users", None, "admin"),
    ("GET", "/api/v1/gateways", None, "admin"),
    ("POST", "/api/v1/gateways", {"name": "gw-x"}, "admin"),
    ("POST", "/api/v1/nodes", {"node_uid": "N2", "display_name": "n"}, "admin"),
    ("PATCH", "/api/v1/nodes/1", {"species": "Tiger"}, "admin"),
    ("POST", "/api/v1/nodes/1/rotate-key", None, "admin"),
    ("GET", "/api/v1/nodes/1/firmware-config", None, "admin"),
    ("DELETE", "/api/v1/geofences/999", None, "admin"),
]
RANK = {"viewer": 0, "operator": 1, "admin": 2}


@pytest.mark.parametrize("method,path,body,minimum", ROUTES)
@pytest.mark.parametrize("role", ["viewer", "operator", "admin"])
def test_rbac_matrix(client, world, method, path, body, minimum, role):
    headers = getattr(world, role)
    r = client.request(method, path, json=body, headers=headers)
    if RANK[role] < RANK[minimum]:
        assert r.status_code == 403, (role, path, r.text)
    else:
        assert r.status_code not in (401, 403), (role, path, r.text)


def test_user_management(client, world):
    r = client.post(
        "/api/v1/users", json={"email": "new@test.io", "password": "a-long-password-1", "role": "operator"},
        headers=world.admin,
    )  # fmt: skip
    assert r.status_code == 201
    uid = r.json()["id"]
    assert (
        client.post(
            "/api/v1/users", json={"email": "NEW@test.io", "password": "a-long-password-1"}, headers=world.admin
        ).status_code
        == 409
    )
    assert (
        client.post(
            "/api/v1/users", json={"email": "short@test.io", "password": "short"}, headers=world.admin
        ).status_code
        == 422
    )
    h = login(client, "new@test.io", "a-long-password-1")
    # role change revokes existing tokens
    assert client.patch(f"/api/v1/users/{uid}", json={"role": "viewer"}, headers=world.admin).status_code == 200
    assert client.get("/api/v1/auth/me", headers=h).status_code == 401
    assert client.patch(f"/api/v1/users/{uid}", json={"password": "another-long-pass-2"},
                        headers=world.admin).status_code == 200  # fmt: skip
    assert client.patch("/api/v1/users/9999", json={"is_active": False}, headers=world.admin).status_code == 404
    users = client.get("/api/v1/users", headers=world.admin).json()
    assert {u["email"] for u in users} >= {"admin@test.io", "new@test.io"}
    assert all("password" not in k for u in users for k in u)


def test_admin_cannot_lock_themselves_out(client, world):
    me = client.get("/api/v1/auth/me", headers=world.admin).json()
    r = client.patch(f"/api/v1/users/{me['id']}", json={"is_active": False}, headers=world.admin)
    assert r.status_code == 400
    r = client.patch(f"/api/v1/users/{me['id']}", json={"role": "viewer"}, headers=world.admin)
    assert r.status_code == 400


def test_internal_domain_emails_supported(client, world):
    """Found by the live smoke run: EmailStr rejected the default admin@lorafence.local admin."""
    make_user("ops@lorafence.local", Role.viewer)
    login(client, "  OPS@lorafence.local ")
    r = client.post("/api/v1/users", json={"email": "ranger@park.local", "password": "a-long-password-1"},
                    headers=world.admin)  # fmt: skip
    assert r.status_code == 201 and r.json()["email"] == "ranger@park.local"
    for bad in ("no-at-sign", "a@b", "two@@x.io", "sp ace@x.io"):
        r = client.post("/api/v1/users", json={"email": bad, "password": "a-long-password-1"}, headers=world.admin)
        assert r.status_code == 422, bad
