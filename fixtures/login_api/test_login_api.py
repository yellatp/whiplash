import unittest

from app import authenticate


class LoginApiTests(unittest.TestCase):
    def test_valid_credentials(self):
        self.assertTrue(authenticate("admin", "secret"))

    def test_invalid_credentials(self):
        self.assertFalse(authenticate("admin", "wrong"))
        self.assertFalse(authenticate("user", "secret"))


if __name__ == "__main__":
    unittest.main()
