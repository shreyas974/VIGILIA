"""The decision engine (modules M09, M11 and M12): belief, level choice and the safety guard.

The engine is a pure function ``step(state, update, config) -> (state, decision)`` called every
5 seconds during a session. It has no clock, no randomness and no input or output of its own, so the
same arithmetic can be ported to the browser and checked case by case (protocol v1.3, section 11).
"""
