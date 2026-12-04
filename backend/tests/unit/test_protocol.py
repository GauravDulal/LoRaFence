import pytest

from app.core import protocol
from tests.conftest import VECTORS

KEY = bytes.fromhex(VECTORS["hmac_key_hex"])


@pytest.mark.parametrize("vec", VECTORS["frames"], ids=lambda v: v["fields"]["zone"])
def test_shared_vectors_encode_and_verify(vec):
    """Backend must produce byte-identical frames to the firmware parity vectors."""
    assert protocol.encode(KEY, **vec["fields"]) == vec["frame"]
    f = protocol.parse(vec["frame"])
    assert protocol.verify(f, KEY)
    assert (f.node_uid, f.seq, f.zone) == (vec["fields"]["node_uid"], vec["fields"]["seq"], vec["fields"]["zone"])
    assert f.hdop == pytest.approx(vec["fields"]["hdop"])


def test_tampered_frame_fails_verification():
    frame = VECTORS["frames"][0]["frame"]
    tampered = frame.replace("27.689300", "27.689301")
    assert not protocol.verify(protocol.parse(tampered), KEY)
    assert not protocol.verify(protocol.parse(frame), b"\x00" * 32)


GOOD = VECTORS["frames"][0]["frame"]


@pytest.mark.parametrize(
    "frame",
    [
        "",
        "hello",
        GOOD.replace("LF1", "LF2", 1),
        GOOD + "|extra",
        GOOD.replace("NODE_1", "<img src=x>"),
        GOOD.replace("NODE_1", "node_1"),
        GOOD.replace("27.689300", "nan"),
        GOOD.replace("27.689300", "inf"),
        GOOD.replace("27.689300", "95.000000"),
        GOOD.replace("85.327800", "-181.000000"),
        GOOD.replace("|S|", "|X|"),
        GOOD.replace("|1|", "|-1|", 1),
        GOOD.replace("|1|", "|99999999999|", 1),
        GOOD.replace("|1|", "|4294967295|", 1),
        GOOD.replace("|9|9|", "|9|99|"),
        GOOD[:-1] + "G",
        GOOD.replace("NODE_1", "N" * 17),
        GOOD.replace("NODE_1", "NODÉ_1"),
        "LF1|" + "A" * 200,
    ],
)
def test_malformed_frames_rejected(frame):
    with pytest.raises(protocol.FrameError):
        protocol.parse(frame)
