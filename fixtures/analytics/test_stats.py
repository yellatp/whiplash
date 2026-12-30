import unittest

from stats import conversion_lift


class ConversionLiftTests(unittest.TestCase):
    def test_positive_lift(self):
        self.assertGreater(conversion_lift([0, 0, 0, 1], [1, 1, 1, 1]), 0.0)

    def test_equal_rates_is_non_negative(self):
        self.assertGreaterEqual(conversion_lift([0, 1], [0, 1]), 0.0)


if __name__ == "__main__":
    unittest.main()
