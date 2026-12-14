package com.computelink.workload;

import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

// Registry for job kinds. Only rows with executable=true have a browser runner and a Java checker.
public final class Workloads {

    public static final String AUTOMATIC = "automatic";
    public static final String HUMAN = "human";
    public static final String ADAPTER_MISSING = "This workload's execution adapter must be integrated before it can run.";

    public record Spec(
            String id,
            String version,
            String category,
            String categoryLabel,
            String name,
            String description,
            String purpose,
            String calculates,
            String inputNote,
            String outputNote,
            String privacy,
            String checkpointNote,
            String workMode,
            boolean executable,
            boolean checkpoint,
            boolean gpu,
            int minCores,
            List<String> fields,
            String unavailableReason
    ) {
    }

    private static final List<Spec> ALL = List.of(
            auto("hash_chain", "mathematical", "Mathematical", "Hash chain", true, true, false,
                    "Your browser walks a range of numbers and folds each one into a checksum.",
                    "The owner uses that checksum to confirm every step in the range was included.",
                    "A checksum over the numbers in your assigned range.",
                    "The start and end of your range, plus a seed. No file is sent to your device.",
                    "One checksum number.",
                    "This job does not send a private dataset to your device.",
                    "Progress is the share of the range already folded. A saved checkpoint can resume that range."),
            auto("sum_squares", "mathematical", "Mathematical", "Sum of squares", true, true, false,
                    "Your browser adds the square of each number in an assigned range.",
                    "The owner checks the total against a known formula.",
                    "The sum of squares for your range.",
                    "The start and end of your range. No file is sent to your device.",
                    "One total.",
                    "This job does not send a private dataset to your device.",
                    "Progress is the share of the range already added. A saved checkpoint can resume that range."),
            auto("mandelbrot", "mathematical", "Mathematical", "Mandelbrot tile", true, false, false,
                    "Your browser colors one tile of a mathematical image.",
                    "The owner assembles the tiles into one picture.",
                    "The color of each pixel in your tile.",
                    "The tile position and image settings. No photo or private file is sent.",
                    "The colored tile.",
                    "This job does not send a private dataset to your device.",
                    "An interrupted tile starts again. This workload does not resume mid-tile."),
            auto("monte_carlo_pi", "mathematical", "Mathematical", "Monte Carlo Pi", true, true, false,
                    "Your browser counts how many seeded random samples fall inside a unit circle.",
                    "The owner combines every chunk to estimate π as 4 × hits / samples.",
                    "The hit count for your sample range.",
                    "A start and end sample index plus a shared seed. No private file is sent.",
                    "One hit count.",
                    "This job does not send a private dataset to your device.",
                    "Progress is the share of samples counted. A saved checkpoint can resume that range."),
            auto("render_3d", "render_3d", "3D rendering", "3D raytrace tiles", true, false, false,
                    "Your browser raytraces one tile of a small 3D scene on the CPU.",
                    "The owner assembles tiles into the final rendered image.",
                    "The luminance of each pixel in your tile.",
                    "Tile bounds, resolution, sample count, and a built-in scene. No private file is sent.",
                    "The rendered tile pixels.",
                    "This job does not send a private dataset to your device.",
                    "An interrupted tile starts again. This workload does not resume mid-tile."),
            auto("image_processing", "image_processing", "Image processing", "Image filter tiles", true, false, false,
                    "Your browser applies a filter to one tile of the owner's uploaded image.",
                    "The owner reassembles the filtered tiles into the final image.",
                    "Filtered luminance pixels for your tile.",
                    "A crop of the uploaded image plus the selected filter. Overlap pixels are used for neighbourhood filters.",
                    "The processed tile.",
                    "Only the assigned image tiles are downloaded. The full private album is not.",
                    "An interrupted tile starts again. This workload does not resume mid-tile."),
            auto("video_processing", "video_processing", "Video processing", "Video frame segments", true, false, false,
                    "Your browser decodes an assigned frame range from the owner's video and applies a filter.",
                    "The owner collects processed frames into a playable strip or sequence.",
                    "Processed frame pixels and a checksum for your segment.",
                    "A frame range plus the selected operation. The video file is fetched for decoding.",
                    "Processed frames for the assigned range.",
                    "Only the assigned video is downloaded for this job. No other media library is sent.",
                    "An interrupted segment starts again. This workload does not resume mid-segment."),
            human("record_review", "data_processing", "Data processing", "Record review",
                    "You read each assigned text record, correct it if needed, and submit the reviewed text.",
                    "The owner needs a human review of sample records before using them.",
                    "An edited or confirmed text record.",
                    "One text record assigned to this task.",
                    "The reviewed text you submit.",
                    "Only the assigned record text is shown. No bulk private dataset is downloaded.",
                    "Drafts are saved on the coordinator. Closing the browser stops editing until you reopen the task."),
            placeholder("simulation", "Scientific simulation", "Scientific simulation", List.of(
                    "Simulation type", "Parameters", "Iterations", "Precision", "Output variables")),
            placeholder("data_processing", "Data processing", "Data processing", List.of(
                    "Dataset", "Partition", "Batch size", "Transform", "Input schema", "Output schema")),
            placeholder("inference", "AI inference", "AI inference", List.of(
                    "Model name and version", "Input data", "Batch size", "Precision", "Output schema")),
            placeholder("custom", "Custom workload", "Custom workload", List.of(
                    "Adapter id", "Input schema", "Parameters", "Partition", "Output schema", "Validation"))
    );

    private static final Map<String, Spec> BY_ID = ALL.stream().collect(Collectors.toMap(Spec::id, Function.identity()));

    private Workloads() {
    }

    public static List<Spec> all() {
        return ALL;
    }

    public static Spec find(String id) {
        return id == null ? null : BY_ID.get(id);
    }

    public static Spec requireExecutable(String id) {
        Spec spec = find(id);
        if (spec != null && spec.executable()) {
            return spec;
        }
        return null;
    }

    public static String ineligible(Spec spec, Integer reportedCores, Double reportedMemoryGb, boolean reportedGpu, Map<String, Object> requirements) {
        if (spec == null) {
            return "This workload cannot run in the browser.";
        }
        int minCores = spec.minCores();
        Double minMemory = null;
        boolean gpu = spec.gpu();
        if (requirements != null) {
            Object cores = requirements.get("min_cores");
            if (cores instanceof Number number) {
                minCores = Math.max(minCores, number.intValue());
            }
            Object memory = requirements.get("min_memory_gb");
            if (memory instanceof Number number) {
                minMemory = number.doubleValue();
            }
            Object needsGpu = requirements.get("gpu");
            if (Boolean.TRUE.equals(needsGpu)) {
                gpu = true;
            }
        }
        if (gpu && !reportedGpu) {
            return "This job asks for a GPU. This browser has not reported WebGPU.";
        }
        if (reportedCores != null && reportedCores < minCores) {
            return "This job asks for at least " + minCores + " logical processors. This browser reported " + reportedCores + ".";
        }
        if (minMemory != null && reportedMemoryGb != null && reportedMemoryGb < minMemory) {
            return "This job asks for about " + minMemory + " GB of device memory. This browser reported " + reportedMemoryGb + " GB.";
        }
        return null;
    }

    private static Spec auto(
            String id,
            String category,
            String categoryLabel,
            String name,
            boolean executable,
            boolean checkpoint,
            boolean gpu,
            String description,
            String purpose,
            String calculates,
            String inputNote,
            String outputNote,
            String privacy,
            String checkpointNote
    ) {
        return new Spec(id, "1", category, categoryLabel, name, description, purpose, calculates, inputNote, outputNote, privacy, checkpointNote, AUTOMATIC, executable, checkpoint, gpu, 1, List.of(), "");
    }

    private static Spec human(
            String id,
            String category,
            String categoryLabel,
            String name,
            String description,
            String purpose,
            String calculates,
            String inputNote,
            String outputNote,
            String privacy,
            String checkpointNote
    ) {
        return new Spec(id, "1", category, categoryLabel, name, description, purpose, calculates, inputNote, outputNote, privacy, checkpointNote, HUMAN, true, false, false, 1, List.of("Records", "Instructions"), "");
    }

    private static Spec placeholder(String id, String label, String name, List<String> fields) {
        return new Spec(
                id,
                "0",
                id,
                label,
                name,
                "This category is listed so an owner can see what ComputeLink is meant to run later.",
                "",
                "",
                "",
                "",
                "",
                "",
                AUTOMATIC,
                false,
                false,
                false,
                1,
                fields,
                ADAPTER_MISSING
        );
    }
}
