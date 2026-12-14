package com.computelink.compute;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.awt.image.BufferedImage;
import org.junit.jupiter.api.Test;

class ImageOpsTest {

    @Test
    void grayscaleTileIsDeterministic() {
        BufferedImage image = new BufferedImage(32, 24, BufferedImage.TYPE_INT_RGB);
        for (int y = 0; y < 24; y++) {
            for (int x = 0; x < 32; x++) {
                image.setRGB(x, y, (x * 7) << 16 | (y * 9) << 8 | ((x + y) * 3));
            }
        }
        byte[] tile = ImageOps.processTile(image, 0, 0, 16, 12, 0, "grayscale");
        assertEquals(16 * 12, tile.length);
        assertTrue(ImageOps.spotOk(image, tile, 0, 0, 16, 12, 0, "grayscale"));
        assertEquals(TileMath.fold(tile), TileMath.fold(ImageOps.processTile(image, 0, 0, 16, 12, 0, "grayscale")));
    }

    @Test
    void blurUsesOverlapDeterministically() {
        BufferedImage image = new BufferedImage(40, 40, BufferedImage.TYPE_INT_RGB);
        for (int y = 0; y < 40; y++) {
            for (int x = 0; x < 40; x++) {
                image.setRGB(x, y, (x * y) & 0xFFFFFF);
            }
        }
        byte[] tile = ImageOps.processTile(image, 8, 8, 24, 24, 2, "blur");
        assertTrue(ImageOps.spotOk(image, tile, 8, 8, 24, 24, 2, "blur"));
    }
}
