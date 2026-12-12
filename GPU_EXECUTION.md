# GPU execution

WebGPU is optional and only for a sum-of-squares range that ends at or before 4,096 and contains at most 256 steps. The shader writes one square per element. The page keeps that result only when it equals the CPU sum. Any other range, a missing adapter, a device error, or a mismatch uses the CPU loop.

The contributor can turn the attempt off. That setting is stored in this browser and is enforced before the shader runs.

This does not pool GPU memory across devices. A closed browser stops the shader. Detecting an adapter is not treated as a successful GPU run. A physical GPU run on this machine is reported only when a browser actually executes the shader and the sums match.
