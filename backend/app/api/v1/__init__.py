"""Version 1 of the LoRaFence API."""

from fastapi import APIRouter

from app.api.v1 import alerts, auth, gateways, geofences, health, ingest, nodes, stream, users

router = APIRouter()
router.include_router(health.router, tags=["health"])
router.include_router(auth.router, prefix="/auth", tags=["auth"])
router.include_router(users.router, prefix="/users", tags=["users"])
router.include_router(gateways.router, prefix="/gateways", tags=["gateways"])
router.include_router(geofences.router, prefix="/geofences", tags=["geofences"])
router.include_router(nodes.router, prefix="/nodes", tags=["nodes"])
router.include_router(alerts.router, prefix="/alerts", tags=["alerts"])
router.include_router(ingest.router, tags=["ingest"])
router.include_router(stream.router, tags=["stream"])
