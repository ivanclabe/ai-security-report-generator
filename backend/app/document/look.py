"""How a report looks while it is being drawn.

The built-in layout has fixed fonts, colors and page width. A report drawn on a Word template
the user uploaded (word_template.py) takes them from that document instead: fonts and sizes from
its styles, the accent color from its headings or theme, the width from its margins. Risk colors
never change -- they carry meaning.

A context variable rather than one more parameter in every drawing function: a look applies to
one whole document, and two documents drawn at the same time cannot mix theirs.
"""
from contextvars import ContextVar
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Look:
    width: float = 6.5  # inches between the margins
    from_template: bool = False  # fonts and sizes come from the document's own styles
    colors: dict[str, str] = field(default_factory=dict)  # built-in hex -> this document's hex

    def hex(self, color: str) -> str:
        return self.colors.get(color.upper(), color)


BUILT_IN = Look()
current_look: ContextVar[Look] = ContextVar("report_look", default=BUILT_IN)  # frozen: safe to share


def _mix(color: str, other: int, amount: float) -> str:
    channels = (int(color[i:i + 2], 16) for i in (0, 2, 4))
    return "".join(f"{round(c + (other - c) * amount):02X}" for c in channels)


def lighter(color: str, amount: float) -> str:
    return _mix(color, 255, amount)


def darker(color: str, amount: float) -> str:
    return _mix(color, 0, amount)


def _luminance(color: str) -> float:
    def linear(channel: float) -> float:
        return channel / 12.92 if channel <= 0.03928 else ((channel + 0.055) / 1.055) ** 2.4

    r, g, b = (linear(int(color[i:i + 2], 16) / 255) for i in (0, 2, 4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def readable_under_white(color: str) -> str:
    """The same color, dark enough for white text on it (WCAG AA, 4.5:1)."""
    while 1.05 / (_luminance(color) + 0.05) < 4.5:
        color = darker(color, 0.08)
    return color
