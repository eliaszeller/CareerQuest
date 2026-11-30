"""Starter mapping from survey career categories to O*NET-SOC code prefixes.

Major groups follow the 2018 SOC. "Political" has no SOC major group, so it lists
specific occupations. Review this mapping with the team before relying on it.

Since survey version 1.1 the survey scores all eleven fields, so the survey categories and
the browse fields on the Destination screen are the same list.
"""

CATEGORY_SOC_PREFIXES: dict[str, tuple[str, ...]] = {
    "Healthcare": ("29-", "31-"),
    "Business": ("11-", "13-", "41-", "43-"),
    "Education": ("25-",),
    "Military": ("55-",),
    "Law": ("23-",),
    "Trades": ("47-", "49-", "51-"),
    "Political": ("11-1031", "19-3094", "11-9161", "13-1041", "21-1099"),
    "Technology": ("15-",),
    "Engineering": ("17-",),
    "Science": ("19-",),
    "Arts": ("27-",),
}

# Browse fields on the Destination screen. Kept as its own name because the pathways code
# and schemas refer to "fields"; it is the same mapping as the survey categories.
FIELD_SOC_PREFIXES: dict[str, tuple[str, ...]] = dict(CATEGORY_SOC_PREFIXES)


def fields_for(soc: str) -> list[str]:
    """Every browse field an O*NET-SOC code belongs to (usually one)."""
    return [field for field, prefixes in FIELD_SOC_PREFIXES.items() if soc.startswith(prefixes)]
