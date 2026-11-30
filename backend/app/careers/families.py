"""Starter mapping from survey career categories to O*NET-SOC code prefixes.

Major groups follow the 2018 SOC. "Political" has no SOC major group, so it lists
specific occupations. Review this mapping with the team before relying on it.
"""

CATEGORY_SOC_PREFIXES: dict[str, tuple[str, ...]] = {
    "Healthcare": ("29-", "31-"),
    "Business": ("11-", "13-", "41-", "43-"),
    "Education": ("25-",),
    "Military": ("55-",),
    "Law": ("23-",),
    "Trades": ("47-", "49-", "51-"),
    "Political": ("11-1031", "19-3094", "11-9161", "13-1041", "21-1099"),
}

# Browse fields on the Destination screen: the seven survey categories plus four SOC major
# groups the survey cannot reach (see docs/pathways-design.md).
FIELD_SOC_PREFIXES: dict[str, tuple[str, ...]] = {
    **CATEGORY_SOC_PREFIXES,
    "Technology": ("15-",),
    "Engineering": ("17-",),
    "Science": ("19-",),
    "Arts": ("27-",),
}


def fields_for(soc: str) -> list[str]:
    """Every browse field an O*NET-SOC code belongs to (usually one)."""
    return [field for field, prefixes in FIELD_SOC_PREFIXES.items() if soc.startswith(prefixes)]
