package com.computelink.compute;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class RenderMathTest {

    @Test
    void renderTileMatchesSpotSamples() {
        byte[] tile = RenderMath.renderTile(0, 2, 2, 64, 48, 1, "default");
        assertEquals(32 * 24, tile.length);
        assertTrue(RenderMath.spotOk(tile, 0, 2, 2, 64, 48, 1, "default"));
        assertEquals(TileMath.fold(tile), TileMath.fold(tile));
    }

    @Test
    void twinSceneDiffersFromDefault() {
        byte[] a = RenderMath.renderTile(0, 1, 1, 32, 24, 1, "default");
        byte[] b = RenderMath.renderTile(0, 1, 1, 32, 24, 1, "twin");
        assertTrue(TileMath.fold(a) != TileMath.fold(b));
    }
}
