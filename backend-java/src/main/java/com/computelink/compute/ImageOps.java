package com.computelink.compute;

import java.awt.image.BufferedImage;
import java.util.Locale;
import java.util.Set;

/** Deterministic pixel filters for distributed image tiles (luminance output). */
public final class ImageOps {

    public static final Set<String> OPERATIONS = Set.of(
            "grayscale", "blur", "edge", "brightness", "contrast", "sharpen"
    );

    private ImageOps() {
    }

    public static String normalizeOp(String operation) {
        if (operation == null || operation.isBlank()) {
            return "grayscale";
        }
        String op = operation.trim().toLowerCase(Locale.ROOT);
        if (!OPERATIONS.contains(op)) {
            throw new IllegalArgumentException("unsupported image operation");
        }
        return op;
    }

    /** Process a tile of the source image; returns luminance bytes for the inner (non-overlap) region. */
    public static byte[] processTile(
            BufferedImage source,
            int x0,
            int y0,
            int x1,
            int y1,
            int overlap,
            String operation
    ) {
        String op = normalizeOp(operation);
        int width = source.getWidth();
        int height = source.getHeight();
        int ox0 = Math.max(0, x0 - overlap);
        int oy0 = Math.max(0, y0 - overlap);
        int ox1 = Math.min(width, x1 + overlap);
        int oy1 = Math.min(height, y1 + overlap);
        int ow = ox1 - ox0;
        int oh = oy1 - oy0;
        int[] luminance = new int[ow * oh];
        for (int y = oy0; y < oy1; y++) {
            for (int x = ox0; x < ox1; x++) {
                luminance[(y - oy0) * ow + (x - ox0)] = luma(source.getRGB(x, y));
            }
        }
        int[] filtered = apply(luminance, ow, oh, op);
        int span = x1 - x0;
        int high = y1 - y0;
        byte[] out = new byte[span * high];
        int cursor = 0;
        for (int y = y0; y < y1; y++) {
            for (int x = x0; x < x1; x++) {
                int lx = x - ox0;
                int ly = y - oy0;
                out[cursor++] = (byte) clamp(filtered[ly * ow + lx]);
            }
        }
        return out;
    }

    public static boolean spotOk(
            BufferedImage source,
            byte[] raw,
            int x0,
            int y0,
            int x1,
            int y1,
            int overlap,
            String operation
    ) {
        byte[] expected = processTile(source, x0, y0, x1, y1, overlap, operation);
        if (raw == null || raw.length != expected.length) {
            return false;
        }
        int span = x1 - x0;
        int high = y1 - y0;
        if (span <= 0 || high <= 0) {
            return false;
        }
        int[][] points = {
                {0, 0},
                {span - 1, 0},
                {0, high - 1},
                {span - 1, high - 1},
                {span / 2, high / 2}
        };
        for (int[] point : points) {
            int i = point[1] * span + point[0];
            if ((raw[i] & 0xFF) != (expected[i] & 0xFF)) {
                return false;
            }
        }
        return true;
    }

    private static int[] apply(int[] src, int w, int h, String op) {
        return switch (op) {
            case "grayscale" -> src.clone();
            case "brightness" -> map(src, v -> clamp(v + 28));
            case "contrast" -> map(src, v -> clamp((int) Math.round((v - 128) * 1.35 + 128)));
            case "blur" -> convolve(src, w, h, new int[] {1, 2, 1, 2, 4, 2, 1, 2, 1}, 16);
            case "sharpen" -> convolve(src, w, h, new int[] {0, -1, 0, -1, 5, -1, 0, -1, 0}, 1);
            case "edge" -> convolve(src, w, h, new int[] {-1, -1, -1, -1, 8, -1, -1, -1, -1}, 1);
            default -> throw new IllegalArgumentException("unsupported image operation");
        };
    }

    private static int[] map(int[] src, java.util.function.IntUnaryOperator fn) {
        int[] out = new int[src.length];
        for (int i = 0; i < src.length; i++) {
            out[i] = fn.applyAsInt(src[i]);
        }
        return out;
    }

    private static int[] convolve(int[] src, int w, int h, int[] kernel, int divisor) {
        int[] out = new int[src.length];
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                int acc = 0;
                int k = 0;
                for (int ky = -1; ky <= 1; ky++) {
                    for (int kx = -1; kx <= 1; kx++) {
                        int sx = Math.min(w - 1, Math.max(0, x + kx));
                        int sy = Math.min(h - 1, Math.max(0, y + ky));
                        acc += src[sy * w + sx] * kernel[k++];
                    }
                }
                out[y * w + x] = clamp(acc / Math.max(1, divisor));
            }
        }
        return out;
    }

    private static int luma(int rgb) {
        int r = (rgb >> 16) & 0xFF;
        int g = (rgb >> 8) & 0xFF;
        int b = rgb & 0xFF;
        return (r * 30 + g * 59 + b * 11) / 100;
    }

    private static int clamp(int value) {
        return Math.max(0, Math.min(255, value));
    }
}
