# GPU execution

WebGPU is optional and only for a sum-of-squares range that ends at or before 4,096 and contains at most 256 steps. The shader writes one square per element. The page keeps that result only when it equals the CPU sum. Any other range, a missing adapter, a device error, or a mismatch uses the CPU loop.

The contributor can turn the attempt off. That setting is stored in this browser and is enforced before the shader runs.

This does not pool GPU memory across devices. A closed browser stops the shader. Detecting an adapter is not treated as a successful GPU run.

On 13 Dec 2026 the IDE browser, pointed at the Vite server on port 5174, ran the product worker for a leased sum-of-squares range 0–64. The worker reported engine `webgpu`, value 85344, and 280 ms. Java accepted that value for the same lease (`valid: true`). That is one browser on this machine, not a pooled GPU and not a speed claim. The 280 ms includes worker startup for 64 squares, so it is not evidence that the GPU was faster than the CPU.
