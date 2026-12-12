package com.computelink.compute;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class TileMathTest {

    @Test
    void sumOfSquaresMatchesTheClosedForm() {
        assertEquals(TileMath.sumSquares(0, 4), TileMath.sumSquaresClosed(0, 4));
        assertEquals(14, TileMath.sumSquares(0, 4));
        assertEquals(TileMath.sumSquares(3, 20), TileMath.sumSquaresClosed(3, 20));
        assertEquals(TileMath.mask32(TileMath.sumSquares(0, 1000)), TileMath.mask32(TileMath.sumSquaresClosed(0, 1000)));
    }

    @Test
    void hashChainMatchesTheShared32BitStep() {
        assertEquals(1_015_568_748L, TileMath.hashChain(0, 1, 1));
    }

    @Test
    void spotCheckAcceptsARenderedTileAndRejectsAChangedPixel() {
        byte[] tile = TileMath.renderTile(0, 2, 2, 48, 48, 16, 1);
        assertEquals(24 * 24, tile.length);
        assertTrue(TileMath.spotOk(tile, 0, 2, 2, 48, 48, 16, 1));
        assertEquals(TileMath.fold(tile), TileMath.fold(tile));
        tile[0] = (byte) (tile[0] ^ 0xFF);
        assertFalse(TileMath.spotOk(tile, 0, 2, 2, 48, 48, 16, 1));
    }

    @Test
    void tileRowFoldMatchesTheRenderedPrefix() {
        byte[] tile = TileMath.renderTile(0, 2, 2, 48, 48, 16, 1);
        byte[] row = java.util.Arrays.copyOf(tile, 24);
        assertEquals(TileMath.fold(row), TileMath.foldTileRows(0, 2, 2, 48, 48, 16, 1, 1));
    }
}
