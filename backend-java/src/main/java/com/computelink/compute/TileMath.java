package com.computelink.compute;

public final class TileMath {

    public static final int SCALE = 1_000_000;
    public static final int MAX_TILE_PIXELS = 160_000;
    private static final long MASK = 0xFFFFFFFFL;
    private static final long MULTIPLIER = 1_664_525L;
    private static final long INCREMENT = 1_013_904_223L;

    private TileMath() {
    }

    public static long hashChain(int start, int end, long seed) {
        if (end < start) {
            throw new IllegalArgumentException("end before start");
        }
        long acc = seed & MASK;
        for (int index = start; index < end; index++) {
            acc = (acc * MULTIPLIER + index + INCREMENT) & MASK;
        }
        return acc;
    }

    public static long fold(byte[] data) {
        long acc = 0;
        for (byte value : data) {
            acc = foldByte(acc, value & 0xFF);
        }
        return acc;
    }

    /** Fold of the first rowCount rows of a tile. The rest of the tile is not stored. */
    public static long foldTileRows(
            int index,
            int cols,
            int rows,
            int width,
            int height,
            int maxIter,
            int zoom,
            int rowCount
    ) {
        int[] rect = tileRect(index, cols, rows, width, height);
        int span = rect[2] - rect[0];
        int high = rect[3] - rect[1];
        if (rowCount < 0 || rowCount > high || span <= 0) {
            throw new IllegalArgumentException("tile rows");
        }
        long acc = 0;
        int done = 0;
        for (int py = rect[1]; py < rect[3] && done < rowCount; py++) {
            for (int px = rect[0]; px < rect[2]; px++) {
                acc = foldByte(acc, escape(px, py, width, height, maxIter, zoom) & 255);
            }
            done++;
        }
        return acc;
    }

    private static long foldByte(long acc, int sample) {
        return (acc * MULTIPLIER + sample + INCREMENT) & MASK;
    }

    public static int[] chooseGrid(int width, int height, int tiles, int taskLimit) {
        int count = Math.max(1, Math.min(tiles, Math.min(taskLimit, width * height)));
        int cols = Math.max(1, (int) Math.rint(Math.sqrt(count * ((double) width / height))));
        int rows = Math.max(1, (int) Math.ceil(count / (double) cols));
        while (cols * rows > taskLimit) {
            if (cols >= rows && cols > 1) {
                cols--;
            } else if (rows > 1) {
                rows--;
            } else {
                break;
            }
        }
        return new int[] {cols, rows};
    }

    public static int[] tileRect(int index, int cols, int rows, int width, int height) {
        int col = index % cols;
        int row = index / cols;
        return new int[] {
                col * width / cols,
                row * height / rows,
                (col + 1) * width / cols,
                (row + 1) * height / rows
        };
    }

    public static boolean spotOk(
            byte[] raw,
            int index,
            int cols,
            int rows,
            int width,
            int height,
            int maxIter,
            int zoom
    ) {
        int[] rect = tileRect(index, cols, rows, width, height);
        int span = rect[2] - rect[0];
        int high = rect[3] - rect[1];
        if (span <= 0 || high <= 0 || raw.length != span * high) {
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
            int expected = escape(rect[0] + point[0], rect[1] + point[1], width, height, maxIter, zoom) & 255;
            if ((raw[point[1] * span + point[0]] & 0xFF) != expected) {
                return false;
            }
        }
        return true;
    }

    public static byte[] renderTile(int index, int cols, int rows, int width, int height, int maxIter, int zoom) {
        int[] rect = tileRect(index, cols, rows, width, height);
        byte[] out = new byte[(rect[2] - rect[0]) * (rect[3] - rect[1])];
        int cursor = 0;
        for (int py = rect[1]; py < rect[3]; py++) {
            for (int px = rect[0]; px < rect[2]; px++) {
                out[cursor++] = (byte) (escape(px, py, width, height, maxIter, zoom) & 255);
            }
        }
        return out;
    }

    static int escape(int px, int py, int width, int height, int maxIter, int zoom) {
        long spanRe = 3_000_000L / zoom;
        long spanIm = 2_400_000L / zoom;
        long cr = -2_000_000L + (3_000_000L - spanRe) / 2 + (px * spanRe) / width;
        long ci = -1_200_000L + (2_400_000L - spanIm) / 2 + (py * spanIm) / height;
        long zr = 0;
        long zi = 0;
        int iteration = 0;
        long limit = 4L * SCALE;
        while (iteration < maxIter) {
            long zr2 = (zr * zr) / SCALE;
            long zi2 = (zi * zi) / SCALE;
            if (zr2 + zi2 > limit) {
                return iteration;
            }
            zi = (2 * zr * zi) / SCALE + ci;
            zr = zr2 - zi2 + cr;
            iteration++;
        }
        return iteration;
    }

    /** Sum of i² for i in [start, end). Exact for end <= 100_000. */
    public static long sumSquares(int start, int end) {
        if (start < 0 || end < start || end > 100_000) {
            throw new IllegalArgumentException("sum of squares range");
        }
        long sum = 0;
        for (int index = start; index < end; index++) {
            sum += (long) index * index;
        }
        return sum;
    }

    public static long sumSquaresClosed(int start, int end) {
        if (start < 0 || end < start || end > 100_000) {
            throw new IllegalArgumentException("sum of squares range");
        }
        return formula(end) - formula(start);
    }

    public static long mask32(long value) {
        return value & MASK;
    }

    /**
     * Seeded Monte Carlo hits inside the unit circle for sample indices [start, end).
     * Deterministic so Java can verify browser results.
     */
    public static long monteCarloHits(int start, int end, long seed) {
        if (end < start || start < 0) {
            throw new IllegalArgumentException("monte carlo range");
        }
        long hits = 0;
        for (int index = start; index < end; index++) {
            long state = (seed ^ (index * 0x9E3779B97F4A7C15L)) & MASK;
            state = (state * MULTIPLIER + INCREMENT) & MASK;
            long x = state;
            state = (state * MULTIPLIER + INCREMENT) & MASK;
            long y = state;
            double xd = (x / (double) MASK) * 2.0 - 1.0;
            double yd = (y / (double) MASK) * 2.0 - 1.0;
            if (xd * xd + yd * yd <= 1.0) {
                hits++;
            }
        }
        return hits;
    }

    private static long formula(int n) {
        if (n <= 0) {
            return 0;
        }
        long m = n;
        return (m - 1) * m * (2 * m - 1) / 6;
    }
}
