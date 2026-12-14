package com.computelink.compute;

/**
 * Deterministic CPU raytracer for distributed 3D tile rendering.
 * Browser and Java must agree within ±1 luminance on sampled pixels.
 */
public final class RenderMath {

    public static final int MAX_TILE_PIXELS = TileMath.MAX_TILE_PIXELS;
    private static final double EPS = 1e-4;

    private RenderMath() {
    }

    public static byte[] renderTile(
            int index,
            int cols,
            int rows,
            int width,
            int height,
            int samples,
            String scene
    ) {
        int[] rect = TileMath.tileRect(index, cols, rows, width, height);
        byte[] out = new byte[(rect[2] - rect[0]) * (rect[3] - rect[1])];
        int cursor = 0;
        int spp = Math.max(1, Math.min(4, samples));
        for (int py = rect[1]; py < rect[3]; py++) {
            for (int px = rect[0]; px < rect[2]; px++) {
                int sum = 0;
                for (int s = 0; s < spp; s++) {
                    double u = (px + (s + 0.5) / spp) / width;
                    double v = (py + 0.5) / height;
                    sum += shade(u, v, scene);
                }
                out[cursor++] = (byte) (sum / spp);
            }
        }
        return out;
    }

    public static boolean spotOk(
            byte[] raw,
            int index,
            int cols,
            int rows,
            int width,
            int height,
            int samples,
            String scene
    ) {
        int[] rect = TileMath.tileRect(index, cols, rows, width, height);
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
        int spp = Math.max(1, Math.min(4, samples));
        for (int[] point : points) {
            int px = rect[0] + point[0];
            int py = rect[1] + point[1];
            int sum = 0;
            for (int s = 0; s < spp; s++) {
                double u = (px + (s + 0.5) / spp) / width;
                double v = (py + 0.5) / height;
                sum += shade(u, v, scene);
            }
            int expected = sum / spp;
            int actual = raw[point[1] * span + point[0]] & 0xFF;
            if (Math.abs(expected - actual) > 1) {
                return false;
            }
        }
        return true;
    }

    /** Luminance 0–255 for normalized image coordinates. */
    static int shade(double u, double v, String scene) {
        // Camera at (0,0,-4), looking toward origin. FOV-ish mapping.
        double x = (u - 0.5) * 2.2;
        double y = (0.5 - v) * 1.65;
        double[] origin = {0, 0, -4};
        double[] dir = normalize(x - origin[0], y - origin[1], 0 - origin[2]);
        Hit hit = closest(origin, dir, scene);
        if (hit == null) {
            // Sky gradient
            double t = 0.5 * (dir[1] + 1);
            return clamp((int) Math.round(40 + 140 * t));
        }
        double[] light = normalize(0.4, 0.85, -0.3);
        double diffuse = Math.max(0, hit.nx * light[0] + hit.ny * light[1] + hit.nz * light[2]);
        double ambient = 0.18;
        double intensity = ambient + 0.82 * diffuse;
        return clamp((int) Math.round(hit.albedo * intensity));
    }

    private static Hit closest(double[] origin, double[] dir, String scene) {
        Sphere[] spheres = spheresFor(scene);
        Hit best = null;
        double bestT = Double.POSITIVE_INFINITY;
        for (Sphere sphere : spheres) {
            double t = intersect(origin, dir, sphere);
            if (t > EPS && t < bestT) {
                bestT = t;
                double hx = origin[0] + dir[0] * t;
                double hy = origin[1] + dir[1] * t;
                double hz = origin[2] + dir[2] * t;
                double[] n = normalize(hx - sphere.cx, hy - sphere.cy, hz - sphere.cz);
                best = new Hit(n[0], n[1], n[2], sphere.albedo);
            }
        }
        // Ground plane y = -1.2
        if (Math.abs(dir[1]) > EPS) {
            double t = (-1.2 - origin[1]) / dir[1];
            if (t > EPS && t < bestT) {
                double hx = origin[0] + dir[0] * t;
                double hz = origin[2] + dir[2] * t;
                if (hx * hx + hz * hz < 18) {
                    bestT = t;
                    int checker = (((int) Math.floor(hx) + (int) Math.floor(hz)) & 1) == 0 ? 210 : 90;
                    best = new Hit(0, 1, 0, checker);
                }
            }
        }
        return best;
    }

    private static Sphere[] spheresFor(String scene) {
        if ("twin".equals(scene)) {
            return new Sphere[] {
                    new Sphere(-0.7, 0.0, 0.2, 0.7, 220),
                    new Sphere(0.85, -0.2, -0.4, 0.55, 160)
            };
        }
        return new Sphere[] {
                new Sphere(0, 0.1, 0, 0.9, 200),
                new Sphere(-1.1, -0.4, -0.6, 0.45, 140),
                new Sphere(1.15, -0.55, 0.3, 0.35, 240)
        };
    }

    private static double intersect(double[] o, double[] d, Sphere s) {
        double ox = o[0] - s.cx;
        double oy = o[1] - s.cy;
        double oz = o[2] - s.cz;
        double a = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
        double b = 2 * (ox * d[0] + oy * d[1] + oz * d[2]);
        double c = ox * ox + oy * oy + oz * oz - s.r * s.r;
        double disc = b * b - 4 * a * c;
        if (disc < 0) {
            return -1;
        }
        double sqrt = Math.sqrt(disc);
        double t0 = (-b - sqrt) / (2 * a);
        if (t0 > EPS) {
            return t0;
        }
        double t1 = (-b + sqrt) / (2 * a);
        return t1 > EPS ? t1 : -1;
    }

    private static double[] normalize(double x, double y, double z) {
        double len = Math.sqrt(x * x + y * y + z * z);
        if (len < EPS) {
            return new double[] {0, 1, 0};
        }
        return new double[] {x / len, y / len, z / len};
    }

    private static int clamp(int value) {
        return Math.max(0, Math.min(255, value));
    }

    private record Sphere(double cx, double cy, double cz, double r, int albedo) {
    }

    private record Hit(double nx, double ny, double nz, int albedo) {
    }
}
