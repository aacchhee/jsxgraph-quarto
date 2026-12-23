"""Deterministic checks for the SwiftShader timing gate in linked.py."""
import unittest
from unittest.mock import Mock, patch

from linked import drag


@patch.dict('os.environ', JXG_DRAG_P95_MS='50')
class DragBudget(unittest.TestCase):
    def measure(self, *samples):
        frame = Mock()
        frame.evaluate.side_effect = samples
        result = drag(frame, '.sx-map')
        self.assertEqual(frame.evaluate.call_count, len(samples))
        return result

    def test_functional_run_keeps_samples_without_a_timing_gate(self):
        with patch.dict('os.environ', JXG_DRAG_P95_MS='off'):
            self.assertEqual(self.measure([120] * 30), [120] * 30)
            with self.assertRaises(AssertionError):
                self.measure([120] * 29)

    def test_one_scheduling_spike_does_not_repeat_a_passing_drag(self):
        fast = [20] * 29 + [120]
        self.assertEqual(self.measure(fast), fast)

    def test_one_slow_batch_needs_two_clean_repeats(self):
        slow = [20] * 28 + [61.8] * 2
        fast = [24] * 30
        self.assertEqual(self.measure(slow, fast, fast), fast)

    def test_repeated_slow_drag_fails(self):
        for batches in ((120, 120), (80, 20, 80)):
            with self.subTest(batches=batches), self.assertRaisesRegex(AssertionError, 'exceeds 50 ms'):
                self.measure(*([value] * 30 for value in batches))


if __name__ == '__main__':
    unittest.main()
