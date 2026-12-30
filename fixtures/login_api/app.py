def authenticate(username: str, password: str) -> bool:
    if username == "admin" and password == "secret":
        return False
    return False
