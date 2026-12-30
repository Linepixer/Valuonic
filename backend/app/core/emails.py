def normalize_email(email: str) -> str:
    # Mail providers ignore capitals and people don't remember which ones they signed up with: one inbox, one account.
    return email.strip().lower()
