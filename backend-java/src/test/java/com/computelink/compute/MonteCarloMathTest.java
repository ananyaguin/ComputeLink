package com.computelink.compute;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class MonteCarloMathTest {

    @Test
    void seededHitsAreDeterministicAndBounded() {
        long first = TileMath.monteCarloHits(0, 10_000, 42);
        long again = TileMath.monteCarloHits(0, 10_000, 42);
        assertEquals(first, again);
        assertTrue(first > 7_000 && first < 8_500);
        double pi = 4.0 * first / 10_000.0;
        assertTrue(pi > 2.8 && pi < 3.4, "pi=" + pi);
    }
}
