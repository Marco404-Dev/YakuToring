"""Profiles for passive Spanish activation."""

WAKE_LEVELS = {"Baja": .25, "Media": .55, "Alta": .75, "Muy alta": .95}
DEFAULT_WAKE = WAKE_LEVELS["Media"]


def wake_segmenter_options(sensitivity, threshold, silence_ms):
    return {
        "threshold": max(.22, threshold - .24 * sensitivity),
        "silence_ms": min(silence_ms, 640),
        "pre_roll": 20,
        "onset": 2 if sensitivity >= .5 else 3,
        "minimum": 4 if sensitivity >= .9 else 5 if sensitivity >= .5 else 7,
    }
